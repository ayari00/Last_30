import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  HelpCircle,
  Printer,
  RotateCcw,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PageKey } from '../components/Layout';
import { api } from '../services/api';
import type {
  Business,
  CashFlowResponse,
  FinancialSummary,
  ForecastAccuracy,
  RadarIntelligence,
  RisksResponse,
  Transaction,
} from '../types/api';
import { formatMoney, formatShortDate } from '../utils/format';

interface DashboardPageProps {
  business: Business | null;
  transactions: Transaction[];
  onNavigate: (page: PageKey) => void;
  onTestWhatIfPrompt?: (prompt: string) => void;
}

function MetricCard({
  label,
  value,
  subtext,
  tooltip,
  highlight = 'default',
}: {
  label: string;
  value: string;
  subtext: string;
  tooltip: string;
  highlight?: 'default' | 'positive' | 'warning' | 'danger';
}) {
  const accent =
    highlight === 'positive'
      ? 'text-[#148A83]'
      : highlight === 'warning'
        ? 'text-amber-700'
        : highlight === 'danger'
          ? 'text-rose-700'
          : 'text-[#14243A]';

  const borderTop =
    highlight === 'positive'
      ? 'border-t-2 border-t-[#148A83]'
      : highlight === 'warning'
        ? 'border-t-2 border-t-amber-500'
        : highlight === 'danger'
          ? 'border-t-2 border-t-rose-600'
          : 'border-t-2 border-t-[#2463A6]';

  return (
    <div
      className={`bg-white border border-slate-200 ${borderTop} rounded-xl p-5 space-y-1.5 shadow-2xs`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A]">
          {label}
        </span>
        <span title={tooltip} className="text-slate-400 hover:text-[#2463A6] cursor-help">
          <HelpCircle className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className={`text-2xl font-bold tabular-nums ${accent}`}>{value}</div>
      <p className="text-xs text-[#5C6B7A] leading-snug">{subtext}</p>
    </div>
  );
}

export function DashboardPage({
  business,
  transactions,
  onNavigate,
  onTestWhatIfPrompt,
}: DashboardPageProps) {
  const [horizonDays, setHorizonDays] = useState<number>(30);
  const [step, setStep] = useState<'daily' | 'weekly'>('daily');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showAssumptions, setShowAssumptions] = useState(false);

  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowResponse | null>(null);
  const [risks, setRisks] = useState<RisksResponse | null>(null);
  const [intel, setIntel] = useState<RadarIntelligence | null>(null);
  const [accuracy, setAccuracy] = useState<ForecastAccuracy | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!business) return;
    let active = true;
    const bizId = business.id;

    async function fetchAll() {
      setLoading(true);
      setError(null);
      try {
        const [s, cf, r, ri, fa] = await Promise.all([
          api.getFinancialSummary(bizId, { startDate, endDate }),
          api.getCashFlow(bizId, { horizonDays, step, startDate, endDate }),
          api.getRisks(bizId, { horizonDays }),
          api.getRadarIntelligence(bizId, { horizonDays, step }),
          api.getForecastAccuracy(bizId),
        ]);
        if (!active) return;
        setSummary(s);
        setCashFlow(cf);
        setRisks(r);
        setIntel(ri);
        setAccuracy(fa);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load financial analytics.');
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchAll();
    return () => {
      active = false;
    };
  }, [business, horizonDays, step, startDate, endDate, transactions.length]);

  if (!business) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl shadow-2xs">
        <div className="flex items-start gap-4">
          <div className="h-11 w-11 rounded-lg bg-[#EEF4F8] text-[#2463A6] flex items-center justify-center shrink-0">
            <Settings className="h-5 w-5" />
          </div>
          <div className="space-y-3">
            <h1 className="text-xl font-semibold text-[#14243A]">
              Create your business profile to begin
            </h1>
            <p className="text-sm text-[#5C6B7A] leading-relaxed">
              Set up your business profile, base currency, and opening cash balance, then import
              a ledger or enter transactions to view cash-flow projections and risk alerts.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2463A6] text-white text-sm font-medium hover:bg-[#1b4e84] cursor-pointer"
            >
              Go to Business Settings
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hasAnyRecords =
    summary &&
    (summary.data_coverage.actual_transactions_count > 0 ||
      summary.data_coverage.estimate_transactions_count > 0 ||
      summary.data_coverage.pending_obligations_count > 0);

  if (summary && !hasAnyRecords) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl shadow-2xs">
          <div className="flex items-start gap-4">
            <div className="h-11 w-11 rounded-lg bg-[#EEF4F8] text-[#148A83] flex items-center justify-center shrink-0">
              <Activity className="h-5 w-5" />
            </div>
            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-[#14243A]">
                Waiting for financial records for {business.name}
              </h2>
              <p className="text-sm text-[#5C6B7A] leading-relaxed">
                Your opening cash balance is{' '}
                <span className="font-semibold text-[#14243A]">
                  {formatMoney(summary.opening_cash_balance, summary.currency)}
                </span>
                . Upload a CSV or Excel ledger, enter transactions, or add upcoming obligations to
                activate cash-flow forecasting and risk monitoring.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('financial-data')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] cursor-pointer"
              >
                <Database className="h-4 w-4" />
                Import or Enter Data
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const projectionChartData = (cashFlow?.projection ?? []).map((p) => ({
    label: formatShortDate(p.period_label),
    rawLabel: p.period_label,
    endingCash: Number(p.ending_cash),
    confidenceLow:
      p.confidence_low !== undefined && p.confidence_low !== null
        ? Number(p.confidence_low)
        : undefined,
    confidenceHigh:
      p.confidence_high !== undefined && p.confidence_high !== null
        ? Number(p.confidence_high)
        : undefined,
  }));

  const hasConfidenceBand = projectionChartData.some(
    (d) => d.confidenceLow !== undefined && d.confidenceHigh !== undefined,
  );

  const monthlyChartData = (cashFlow?.monthly_trends ?? []).map((m) => ({
    month: m.month,
    actualIncome: Number(m.actual_income),
    actualExpenses: Number(m.actual_expenses),
    estimatedNet: Number(m.estimated_income) - Number(m.estimated_expenses),
  }));

  const hasEstimatesInMonthly = monthlyChartData.some((m) => m.estimatedNet !== 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[#14243A]">{business.name}</h1>
            {summary && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EEF4F8] border border-slate-200 text-xs font-medium text-[#5C6B7A]">
                {summary.data_coverage.actual_transactions_count} actual
                {summary.data_coverage.estimate_transactions_count > 0 &&
                  ` · ${summary.data_coverage.estimate_transactions_count} estimates`}
                {summary.data_coverage.pending_obligations_count > 0 &&
                  ` · ${summary.data_coverage.pending_obligations_count} obligations`}
              </span>
            )}
          </div>
          {summary?.data_coverage.last_updated_at && (
            <p className="text-xs text-[#5C6B7A]">
              Last updated {new Date(summary.data_coverage.last_updated_at).toLocaleString()}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5 text-xs shadow-2xs">
          <input
            type="date"
            aria-label="Filter start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="border border-slate-200 rounded-md px-2 py-1 text-[#14243A]"
          />
          <span className="text-[#5C6B7A]">to</span>
          <input
            type="date"
            aria-label="Filter end date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="border border-slate-200 rounded-md px-2 py-1 text-[#14243A]"
          />
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              title="Clear date filter"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#5C6B7A] hover:bg-slate-100 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
          <div className="h-4 w-px bg-slate-200 mx-0.5 hidden sm:block" />
          <select
            aria-label="Projection horizon"
            value={horizonDays}
            onChange={(e) => setHorizonDays(Number(e.target.value))}
            className="border border-slate-200 rounded-md px-2 py-1 font-medium text-[#14243A]"
          >
            <option value={30}>30 Days</option>
            <option value={60}>60 Days</option>
            <option value={90}>90 Days</option>
          </select>
          <select
            aria-label="Projection step"
            value={step}
            onChange={(e) => setStep(e.target.value as 'daily' | 'weekly')}
            className="border border-slate-200 rounded-md px-2 py-1 font-medium text-[#14243A]"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
          <button
            type="button"
            onClick={() => window.print()}
            title="Print or save PDF brief"
            className="no-print inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EEF4F8] text-[#2463A6] font-medium hover:bg-slate-200 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Export Brief
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="text-sm text-[#5C6B7A]">Calculating resilience metrics &amp; forecast...</div>
      ) : (
        summary &&
        cashFlow &&
        risks && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Current Cash Position"
                value={formatMoney(summary.current_cash_balance, summary.currency)}
                subtext={`Opening ${formatMoney(summary.opening_cash_balance, summary.currency)}`}
                tooltip="Opening cash balance plus all paid actual inflows minus all paid actual outflows up to today."
                highlight={Number(summary.current_cash_balance) < 0 ? 'danger' : 'default'}
              />
              <MetricCard
                label="Net Realized Cash Flow"
                value={formatMoney(summary.net_realized_cash_flow, summary.currency)}
                subtext={`In ${formatMoney(summary.realized_income, summary.currency)} · Out ${formatMoney(summary.realized_expenses, summary.currency)}`}
                tooltip="Total Cash Inflows minus Total Cash Outflows for actual paid transactions in the active date filter."
                highlight={Number(summary.net_realized_cash_flow) >= 0 ? 'positive' : 'warning'}
              />
              <MetricCard
                label="Upcoming Obligations (30d)"
                value={formatMoney(summary.upcoming_obligations_30d, summary.currency)}
                subtext={`90-day horizon: ${formatMoney(summary.upcoming_obligations_90d, summary.currency)}`}
                tooltip="Scheduled pending payables due within the next 30 or 90 days."
                highlight={
                  Number(summary.upcoming_obligations_30d) > Number(summary.current_cash_balance)
                    ? 'danger'
                    : 'default'
                }
              />
              <MetricCard
                label="Estimated Cash Runway"
                value={
                  summary.estimated_runway_days !== null
                    ? `${summary.estimated_runway_days} days`
                    : summary.runway_status === 'cash_positive'
                      ? 'Cash Positive'
                      : 'Needs History'
                }
                subtext={
                  summary.estimated_runway_days !== null
                    ? 'Based on historical daily net burn'
                    : summary.runway_status === 'cash_positive'
                      ? 'Historical inflows cover outflows'
                      : 'Needs >= 2 months of paid records'
                }
                tooltip={summary.runway_formula_note}
                highlight={
                  summary.estimated_runway_days !== null && summary.estimated_runway_days < 30
                    ? 'danger'
                    : summary.runway_status === 'cash_positive'
                      ? 'positive'
                      : 'default'
                }
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4 shadow-2xs">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A]">
                    Outstanding Receivables
                  </p>
                  <p className="text-xl font-bold tabular-nums text-[#148A83] mt-0.5">
                    {formatMoney(summary.outstanding_receivables, summary.currency)}
                  </p>
                  {Number(summary.overdue_receivables) > 0 && (
                    <p className="text-xs font-medium text-rose-700 mt-0.5">
                      Overdue: {formatMoney(summary.overdue_receivables, summary.currency)}
                    </p>
                  )}
                </div>
                <div className="h-10 w-px bg-slate-200" />
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A]">
                    Outstanding Payables
                  </p>
                  <p className="text-xl font-bold tabular-nums text-[#14243A] mt-0.5">
                    {formatMoney(summary.outstanding_payables, summary.currency)}
                  </p>
                  {Number(summary.overdue_payables) > 0 && (
                    <p className="text-xs font-medium text-amber-700 mt-0.5">
                      Overdue: {formatMoney(summary.overdue_payables, summary.currency)}
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A]">
                    {horizonDays}-Day Projected Cash
                  </p>
                  <p
                    className={`text-xl font-bold tabular-nums mt-0.5 ${
                      Number(cashFlow.projected_ending_cash) < 0
                        ? 'text-rose-700'
                        : 'text-[#2463A6]'
                    }`}
                  >
                    {formatMoney(cashFlow.projected_ending_cash, cashFlow.currency)}
                  </p>
                  <p className="text-xs text-[#5C6B7A] mt-0.5">
                    Lowest: {formatMoney(cashFlow.lowest_projected_cash, cashFlow.currency)}
                    {cashFlow.lowest_cash_date
                      ? ` (${formatShortDate(cashFlow.lowest_cash_date)})`
                      : ''}
                  </p>
                </div>
                {cashFlow.first_shortfall_date ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('decision-lab')}
                    className="px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    Shortfall {formatShortDate(cashFlow.first_shortfall_date)} &rarr;
                  </button>
                ) : (
                  <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                    Cash buffer positive
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[#14243A]">
                      Projected Cash Trajectory ({horizonDays} Days)
                    </h2>
                    <p className="text-xs text-[#5C6B7A]">
                      {hasConfidenceBand
                        ? 'Projected liquidity with 80% confidence band.'
                        : 'Projected liquidity across scheduled payables, receivables, and estimates.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAssumptions((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2463A6] hover:underline cursor-pointer shrink-0"
                  >
                    Assumptions
                    {showAssumptions ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={projectionChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val) => formatMoney(Number(val), business.currency)}
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.rawLabel ?? ''
                        }
                      />
                      <ReferenceLine y={0} stroke="#DC2626" strokeDasharray="4 4" />
                      {hasConfidenceBand && (
                        <>
                          <Area
                            type="monotone"
                            dataKey="confidenceHigh"
                            name="80% Upper Bound"
                            stroke="none"
                            fill="#2463A6"
                            fillOpacity={0.12}
                          />
                          <Area
                            type="monotone"
                            dataKey="confidenceLow"
                            name="80% Lower Bound"
                            stroke="#94A3B8"
                            strokeDasharray="2 2"
                            fill="#FFFFFF"
                            fillOpacity={0.75}
                          />
                        </>
                      )}
                      <Line
                        type="monotone"
                        dataKey="endingCash"
                        name="Projected Cash"
                        stroke="#2463A6"
                        strokeWidth={2.5}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                {showAssumptions && (
                  <div className="text-xs text-[#5C6B7A] bg-[#F7F9FB] border border-slate-200 rounded-lg p-3 space-y-3">
                    <ul className="space-y-1 list-disc pl-5">
                      {cashFlow.assumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                    {intel && intel.model_comparisons.length > 0 && (
                      <div className="pt-2 border-t border-slate-200">
                        <p className="font-semibold text-[#14243A] mb-1.5">
                          Forecast Model Calibration
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {intel.model_comparisons.map((m) => (
                            <div
                              key={m.model_name}
                              className={`rounded border px-2.5 py-1.5 ${
                                m.selected
                                  ? 'bg-white border-[#2463A6]/40 text-[#14243A]'
                                  : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              <div className="font-medium truncate">{m.display_name}</div>
                              <div className="text-[11px] tabular-nums">
                                Avg error: {formatMoney(m.mae, business.currency)}
                                {m.selected ? ' · Active' : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {accuracy && accuracy.matured_count > 0 && (
                      <div className="pt-2 border-t border-slate-200">
                        <p className="font-semibold text-[#14243A] mb-1">
                          Realized Forecast Accuracy ({accuracy.matured_count} matured snapshot
                          {accuracy.matured_count > 1 ? 's' : ''})
                        </p>
                        <p className="text-[11px] text-[#5C6B7A]">
                          Average variance vs. actual cash outcomes:{' '}
                          <span className="font-semibold text-[#14243A]">
                            {formatMoney(accuracy.realized_mae, accuracy.currency)}
                          </span>
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[#14243A]">
                      Monthly Cash-Flow Trend
                    </h2>
                    <p className="text-xs text-[#5C6B7A]">
                      Historical realized inflows vs. outflows
                      {hasEstimatesInMonthly ? ' (plus entered estimates)' : ''}.
                    </p>
                  </div>
                </div>

                {monthlyChartData.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-sm text-[#5C6B7A]">
                    No monthly transaction data in selected range.
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => formatMoney(Number(val), business.currency)} />
                        <Legend />
                        <Bar
                          dataKey="actualIncome"
                          name="Actual Income"
                          fill="#148A83"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="actualExpenses"
                          name="Actual Expenses"
                          fill="#14243A"
                          radius={[4, 4, 0, 0]}
                        />
                        {hasEstimatesInMonthly && (
                          <Bar
                            dataKey="estimatedNet"
                            name="Estimated Net"
                            fill="#D97706"
                            radius={[4, 4, 0, 0]}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {intel && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-5 w-5 text-[#2463A6]" />
                    <div>
                      <h2 className="text-base font-semibold text-[#14243A]">
                        Forecast &amp; Resilience Insights
                      </h2>
                      <p className="text-xs text-[#5C6B7A]">
                        Cash-flow trajectory, timing bottlenecks, and recommended stress tests.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-4 space-y-2.5">
                    <p className="text-sm font-medium text-[#14243A] leading-relaxed">
                      {intel.executive_summary}
                    </p>
                    <p className="text-xs text-[#5C6B7A]">{intel.forecast_reliability}</p>
                    {intel.timing_and_seasonality_notes.length > 0 && (
                      <ul className="list-disc pl-4 text-xs text-[#5C6B7A] space-y-1">
                        {intel.timing_and_seasonality_notes.map((n, idx) => (
                          <li key={idx}>{n}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-3">
                    {intel.suggested_scenarios.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-[#14243A]">
                          Recommended Stress Tests
                        </p>
                        <div className="grid grid-cols-1 gap-2">
                          {intel.suggested_scenarios.map((sc, idx) => (
                            <div
                              key={idx}
                              className="bg-[#F7F9FB] border border-slate-200 rounded-lg px-3 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#14243A] truncate">
                                  {sc.title}
                                </p>
                                <p className="text-[11px] text-[#5C6B7A] truncate">
                                  {sc.rationale}
                                </p>
                              </div>
                              {onTestWhatIfPrompt && (
                                <button
                                  type="button"
                                  onClick={() => onTestWhatIfPrompt(sc.prompt)}
                                  className="text-xs font-semibold text-[#2463A6] hover:underline shrink-0 cursor-pointer"
                                >
                                  Simulate &rarr;
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-[#2463A6]" />
                  <h2 className="text-base font-semibold text-[#14243A]">
                    Risk Alerts{risks.alerts.length > 0 ? ` (${risks.alerts.length})` : ''}
                  </h2>
                </div>
                {risks.anomalies.length > 0 && (
                  <span
                    title={risks.anomaly_method_note}
                    className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-medium cursor-help"
                  >
                    {risks.anomalies.length} statistical outlier(s)
                  </span>
                )}
              </div>

              {risks.alerts.length === 0 ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  No liquidity, obligation, or receivable risk alerts triggered for this horizon.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {risks.alerts.map((alert) => {
                    const actionPage: PageKey =
                      alert.category === 'liquidity' || alert.category === 'obligations'
                        ? 'interventions'
                        : 'decision-lab';
                    const actionLabel =
                      actionPage === 'interventions'
                        ? 'Compare Interventions'
                        : 'Test in Decision Lab';

                    return (
                      <div
                        key={alert.id}
                        className={`border rounded-lg p-4 space-y-2 ${
                          alert.severity === 'high'
                            ? 'border-rose-200 bg-rose-50/40'
                            : alert.severity === 'medium'
                              ? 'border-amber-200 bg-amber-50/40'
                              : 'border-slate-200 bg-[#F7F9FB]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AlertTriangle
                              className={`h-4 w-4 shrink-0 ${
                                alert.severity === 'high'
                                  ? 'text-rose-600'
                                  : alert.severity === 'medium'
                                    ? 'text-amber-600'
                                    : 'text-[#2463A6]'
                              }`}
                            />
                            <span className="font-semibold text-sm text-[#14243A]">
                              {alert.title}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                              alert.severity === 'high'
                                ? 'bg-rose-100 text-rose-800'
                                : alert.severity === 'medium'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {alert.severity}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-[#14243A]">{alert.evidence}</p>
                        <p className="text-xs text-[#5C6B7A] leading-relaxed">
                          {alert.explanation}
                        </p>
                        <div className="pt-1 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#5C6B7A]">
                            {alert.affected_period}
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigate(actionPage)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2463A6] hover:underline cursor-pointer"
                          >
                            {actionLabel}
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
}
