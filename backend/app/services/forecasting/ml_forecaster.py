"""Local statistical and ML time-series forecasting with walk-forward evaluation."""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
import math

import numpy as np

from app.models.transaction import Transaction
from app.services.financial.calculator import compute_monthly_trends, q2


@dataclass
class ModelEvaluationMetric:
    model_name: str
    display_name: str
    mae: Decimal
    rmse: Decimal
    sample_count: int
    selected: bool = False


@dataclass
class LocalForecastOutput:
    evaluated: bool
    selected_model: str
    selected_model_label: str
    method_note: str
    daily_inflows: list[Decimal]
    daily_outflows: list[Decimal]
    daily_band_half_width: list[Decimal]
    model_comparisons: list[ModelEvaluationMetric]
    trend_direction: str
    monthly_slope: Decimal | None


def _mae_rmse(actuals: list[float], preds: list[float]) -> tuple[float, float]:
    errs = [a - p for a, p in zip(actuals, preds)]
    mae = sum(abs(e) for e in errs) / len(errs)
    rmse = math.sqrt(sum(e * e for e in errs) / len(errs))
    return mae, rmse


def _holt_predict_next(series: list[float], alpha: float = 0.35, beta: float = 0.15) -> float:
    """Holt's double exponential smoothing one-step forecast."""
    if len(series) == 1:
        return series[0]
    level = series[0]
    trend = series[1] - series[0]
    for val in series[1:]:
        prev_level = level
        level = alpha * val + (1.0 - alpha) * (level + trend)
        trend = beta * (level - prev_level) + (1.0 - beta) * trend
    return level + trend


def _holt_forecast_horizon(
    series: list[float], horizon: int, alpha: float = 0.35, beta: float = 0.15
) -> list[float]:
    if not series:
        return [0.0] * horizon
    if len(series) == 1:
        return [series[0]] * horizon
    level = series[0]
    trend = series[1] - series[0]
    for val in series[1:]:
        prev_level = level
        level = alpha * val + (1.0 - alpha) * (level + trend)
        trend = beta * (level - prev_level) + (1.0 - beta) * trend
    # Dampen trend slightly (phi=0.85) to prevent runaway linear extrapolation over 90 days
    phi = 0.85
    forecasts: list[float] = []
    damped_sum = 0.0
    for h in range(1, horizon + 1):
        damped_sum += phi ** h
        forecasts.append(max(0.0, level + damped_sum * trend))
    return forecasts


def _ridge_trend_seasonal_predict(
    series: list[float], horizon: int, l2_reg: float = 1.0
) -> list[float]:
    """
    Fit linear trend + weekly cyclical (sin/cos) features using closed-form Ridge regression.
    Requires >= 14 observations; falls back to mean if matrix is ill-conditioned.
    """
    n = len(series)
    if n < 14:
        mean_val = max(0.0, sum(series) / max(1, n))
        return [mean_val] * horizon

    def features(idx: int) -> list[float]:
        angle = 2.0 * math.pi * (idx % 7) / 7.0
        return [1.0, idx / max(1.0, float(n)), math.sin(angle), math.cos(angle)]

    X = np.array([features(i) for i in range(n)], dtype=float)
    y = np.array(series, dtype=float)
    reg = np.eye(X.shape[1], dtype=float) * l2_reg
    reg[0, 0] = 0.0  # Do not regularize intercept
    try:
        weights = np.linalg.solve(X.T @ X + reg, X.T @ y)
    except np.linalg.LinAlgError:
        mean_val = max(0.0, float(np.mean(y)))
        return [mean_val] * horizon

    preds: list[float] = []
    for h in range(horizon):
        x_future = np.array(features(n + h), dtype=float)
        preds.append(max(0.0, float(x_future @ weights)))
    return preds


def run_local_ml_forecast(
    transactions: list[Transaction],
    as_of_date: date,
    horizon_days: int,
) -> LocalForecastOutput:
    """
    Evaluate local statistical/ML models out-of-sample (walk-forward) on actual paid history,
    select the lowest-MAE model, and generate forward daily inflows/outflows + uncertainty width.
    Never trains complex models on tiny datasets (< 30 days span).
    """
    paid_actuals = [
        tx
        for tx in transactions
        if not tx.is_estimate and tx.payment_status == "paid" and tx.transaction_date <= as_of_date
    ]

    if not paid_actuals:
        return LocalForecastOutput(
            evaluated=False,
            selected_model="explicit_only",
            selected_model_label="Explicit Obligations & Estimates Only",
            method_note="No historical paid transactions available yet for statistical forecasting.",
            daily_inflows=[Decimal("0.00")] * horizon_days,
            daily_outflows=[Decimal("0.00")] * horizon_days,
            daily_band_half_width=[Decimal("0.00")] * horizon_days,
            model_comparisons=[],
            trend_direction="insufficient_data",
            monthly_slope=None,
        )

    dates = [tx.transaction_date for tx in paid_actuals]
    min_date = min(dates)
    span_days = (as_of_date - min_date).days + 1
    monthly = compute_monthly_trends(paid_actuals)

    # Monthly walk-forward evaluation when >= 3 distinct months exist
    comparisons: list[ModelEvaluationMetric] = []
    monthly_slope: Decimal | None = None
    trend_direction = "insufficient_data"

    if len(monthly) >= 3:
        nets = [float(m.net_cash_flow) for m in monthly]
        x_idx = np.arange(len(nets), dtype=float)
        slope_val = float(np.polyfit(x_idx, np.array(nets, dtype=float), 1)[0])
        monthly_slope = q2(Decimal(str(slope_val)))
        if slope_val > 50.0:
            trend_direction = "improving"
        elif slope_val < -50.0:
            trend_direction = "declining"
        else:
            trend_direction = "stable"

        actual_eval: list[float] = []
        naive_preds: list[float] = []
        ma_preds: list[float] = []
        holt_preds: list[float] = []

        for i in range(2, len(nets)):
            actual_eval.append(nets[i])
            naive_preds.append(nets[i - 1])
            ma_preds.append((nets[i - 1] + nets[i - 2]) / 2.0)
            holt_preds.append(_holt_predict_next(nets[:i]))

        candidates = [
            ("naive_persistence", "Naive Persistence (Last Month)", naive_preds),
            ("moving_average", "2-Month Moving Average", ma_preds),
            ("holt_linear_trend", "Holt Linear Trend Smoothing", holt_preds),
        ]
        for key, label, preds in candidates:
            mae, rmse = _mae_rmse(actual_eval, preds)
            comparisons.append(
                ModelEvaluationMetric(
                    model_name=key,
                    display_name=label,
                    mae=q2(Decimal(str(mae))),
                    rmse=q2(Decimal(str(rmse))),
                    sample_count=len(actual_eval),
                )
            )

    # Daily series modeling when >= 30 days span exists
    if span_days < 30:
        if comparisons:
            best = min(comparisons, key=lambda c: c.mae)
            best.selected = True
            selected_name = best.model_name
            selected_label = best.display_name
        else:
            selected_name = "explicit_only"
            selected_label = "Explicit Obligations & Estimates Only"
        return LocalForecastOutput(
            evaluated=len(comparisons) > 0,
            selected_model=selected_name,
            selected_model_label=selected_label,
            method_note=(
                f"Observed history spans {span_days} day(s); statistical daily run-rate requires "
                "at least 30 days of historical span."
            ),
            daily_inflows=[Decimal("0.00")] * horizon_days,
            daily_outflows=[Decimal("0.00")] * horizon_days,
            daily_band_half_width=[Decimal("0.00")] * horizon_days,
            model_comparisons=comparisons,
            trend_direction=trend_direction,
            monthly_slope=monthly_slope,
        )

    # Build daily inflow, outflow, and net series over [min_date, as_of_date]
    daily_in_map: dict[date, float] = {}
    daily_out_map: dict[date, float] = {}
    for tx in paid_actuals:
        amt = float(tx.amount)
        if tx.transaction_type == "income":
            daily_in_map[tx.transaction_date] = daily_in_map.get(tx.transaction_date, 0.0) + amt
        else:
            daily_out_map[tx.transaction_date] = daily_out_map.get(tx.transaction_date, 0.0) + amt

    daily_in_series: list[float] = []
    daily_out_series: list[float] = []
    daily_net_series: list[float] = []
    for offset in range(span_days):
        d = min_date + timedelta(days=offset)
        inc = daily_in_map.get(d, 0.0)
        exp = daily_out_map.get(d, 0.0)
        daily_in_series.append(inc)
        daily_out_series.append(exp)
        daily_net_series.append(inc - exp)

    # Daily walk-forward backtest if >= 28 days and no monthly comparison yet (or refine with Ridge)
    daily_residuals: list[float] = []
    if len(daily_net_series) >= 28:
        start_eval = max(14, len(daily_net_series) - min(14, len(daily_net_series) // 3))
        d_actuals: list[float] = []
        d_ma: list[float] = []
        d_holt: list[float] = []
        d_ridge: list[float] = []

        for idx in range(start_eval, len(daily_net_series)):
            hist = daily_net_series[:idx]
            d_actuals.append(daily_net_series[idx])
            window = hist[-14:]
            d_ma.append(sum(window) / len(window))
            d_holt.append(_holt_predict_next(hist))
            d_ridge.append(
                _ridge_trend_seasonal_predict(daily_in_series[:idx], 1)[0]
                - _ridge_trend_seasonal_predict(daily_out_series[:idx], 1)[0]
            )

        if not comparisons:
            daily_candidates = [
                ("moving_average", "14-Day Moving Average", d_ma),
                ("holt_linear_trend", "Holt Exponential Smoothing", d_holt),
                ("ridge_trend_seasonal", "Ridge Trend + Weekly Seasonality", d_ridge),
            ]
            for key, label, preds in daily_candidates:
                mae, rmse = _mae_rmse(d_actuals, preds)
                comparisons.append(
                    ModelEvaluationMetric(
                        model_name=key,
                        display_name=label,
                        mae=q2(Decimal(str(mae))),
                        rmse=q2(Decimal(str(rmse))),
                        sample_count=len(d_actuals),
                    )
                )

        # Compute daily residual std for empirical confidence bands
        best_tmp = min(comparisons, key=lambda c: c.mae)
        if best_tmp.model_name == "ridge_trend_seasonal":
            chosen_preds = d_ridge
        elif best_tmp.model_name == "holt_linear_trend":
            chosen_preds = d_holt
        else:
            chosen_preds = d_ma
        daily_residuals = [a - p for a, p in zip(d_actuals, chosen_preds)]

    if comparisons:
        best = min(comparisons, key=lambda c: c.mae)
        best.selected = True
        selected_model = best.model_name
        selected_label = best.display_name
    else:
        selected_model = "moving_average"
        selected_label = "Historical Daily Average"

    # Generate forward daily inflows & outflows using the winning model
    if selected_model == "ridge_trend_seasonal":
        f_in = _ridge_trend_seasonal_predict(daily_in_series, horizon_days)
        f_out = _ridge_trend_seasonal_predict(daily_out_series, horizon_days)
    elif selected_model == "holt_linear_trend":
        f_in = _holt_forecast_horizon(daily_in_series, horizon_days)
        f_out = _holt_forecast_horizon(daily_out_series, horizon_days)
    elif selected_model == "naive_persistence":
        # For daily projection when monthly naive won, use recent 30-day average rather than single-day spike
        tail_in = daily_in_series[-30:]
        tail_out = daily_out_series[-30:]
        avg_in = sum(tail_in) / len(tail_in)
        avg_out = sum(tail_out) / len(tail_out)
        f_in = [avg_in] * horizon_days
        f_out = [avg_out] * horizon_days
    else:
        avg_in = sum(daily_in_series) / len(daily_in_series)
        avg_out = sum(daily_out_series) / len(daily_out_series)
        f_in = [avg_in] * horizon_days
        f_out = [avg_out] * horizon_days

    # Empirical 80% uncertainty band width: z=1.28 * residual_std * sqrt(h)
    if daily_residuals:
        res_std = float(np.std(np.array(daily_residuals, dtype=float)))
    else:
        res_std = float(np.std(np.array(daily_net_series, dtype=float))) if len(daily_net_series) > 1 else 0.0

    band_widths = [
        q2(Decimal(str(1.28 * res_std * math.sqrt(h))))
        for h in range(1, horizon_days + 1)
    ]

    return LocalForecastOutput(
        evaluated=len(comparisons) > 0,
        selected_model=selected_model,
        selected_model_label=selected_label,
        method_note=(
            f"Evaluated {len(comparisons)} local forecasting model(s) out-of-sample across "
            f"{span_days} days of actual history; selected '{selected_label}' (lowest MAE)."
            if comparisons
            else f"Historical daily average over {span_days} days of actual history."
        ),
        daily_inflows=[q2(Decimal(str(max(0.0, v)))) for v in f_in],
        daily_outflows=[q2(Decimal(str(max(0.0, v)))) for v in f_out],
        daily_band_half_width=band_widths,
        model_comparisons=comparisons,
        trend_direction=trend_direction,
        monthly_slope=monthly_slope,
    )
