import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  HelpCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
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
  AIChartPoint,
  AIRadarDashboardResponse,
  Business,
  CashFlowResponse,
  FinancialSummary,
  ForecastAccuracy,
  RisksResponse,
  Transaction,
} from '../types/api';
import { formatMoney, formatShortDate } from '../utils/format';

interface DashboardPageProps {
  business: Business | null;
  transactions: Transaction[];
  onNavigate: (page: PageKey) => void;
  onTestWhatIfPrompt?: (prompt: string) => void;
  assistantEnabled?: boolean;
  onTriggerVoiceAssistant?: () => void;
}

function buildAIChartSeries(
  cashFlow: CashFlowResponse | null,
  aiPoints: AIChartPoint[] | undefined,
) {
  const basePoints = cashFlow?.projection ?? [];
  if (basePoints.length === 0 || !aiPoints || aiPoints.length === 0) return [];

  const aiByLabel = new Map<string, { proj: number; low: number; high: number }>();
  for (const pt of aiPoints) {
    const proj = Number(pt.projected_cash);
    const low = Number(pt.low_cash);
    const high = Number(pt.high_cash);
    if (!Number.isNaN(proj) && !Number.isNaN(low) && !Number.isNaN(high)) {
      aiByLabel.set(pt.period_label, { proj, low, high });
    }
  }

  const matchedIndices: number[] = [];
  basePoints.forEach((p, idx) => {
    if (aiByLabel.has(p.period_label)) {
      matchedIndices.push(idx);
    }
  });

  if (matchedIndices.length === 0) {
    return aiPoints.map((pt) => ({
      label: formatShortDate(pt.period_label),
      rawLabel: pt.period_label,
      endingCash: Number(pt.projected_cash),
      confidenceLow: Number(pt.low_cash),
      confidenceHigh: Number(pt.high_cash),
    }));
  }

  const interpolateAi = (idx: number): { proj: number; low: number; high: number } | null => {
    const direct = aiByLabel.get(basePoints[idx].period_label);
    if (direct) return direct;
    if (matchedIndices.length === 1) {
      return aiByLabel.get(basePoints[matchedIndices[0]].period_label) ?? null;
    }
    if (idx <= matchedIndices[0]) {
      return aiByLabel.get(basePoints[matchedIndices[0]].period_label) ?? null;
    }
    const lastMatch = matchedIndices[matchedIndices.length - 1];
    if (idx >= lastMatch) {
      return aiByLabel.get(basePoints[lastMatch].period_label) ?? null;
    }
    for (let k = 0; k < matchedIndices.length - 1; k += 1) {
      const left = matchedIndices[k];
      const right = matchedIndices[k + 1];
      if (idx >= left && idx <= right) {
        const leftVal = aiByLabel.get(basePoints[left].period_label);
        const rightVal = aiByLabel.get(basePoints[right].period_label);
        if (!leftVal || !rightVal) return null;
        const t = right === left ? 0 : (idx - left) / (right - left);
        return {
          proj: Number((leftVal.proj + (rightVal.proj - leftVal.proj) * t).toFixed(2)),
          low: Number((leftVal.low + (rightVal.low - leftVal.low) * t).toFixed(2)),
          high: Number((leftVal.high + (rightVal.high - leftVal.high) * t).toFixed(2)),
        };
      }
    }
    return null;
  };

  return basePoints
    .map((p, idx) => {
      const aiVal = interpolateAi(idx);
      if (!aiVal) return null;
      return {
        label: formatShortDate(p.period_label),
        rawLabel: p.period_label,
        endingCash: aiVal.proj,
        confidenceLow: aiVal.low,
        confidenceHigh: aiVal.high,
      };
    })
    .filter((pt): pt is NonNullable<typeof pt> => pt !== null);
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
  assistantEnabled = false,
  onTriggerVoiceAssistant,
}: DashboardPageProps) {
  const [horizonDays, setHorizonDays] = useState<number>(30);
  const [step, setStep] = useState<'daily' | 'weekly'>('daily');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showAssumptions, setShowAssumptions] = useState(false);

  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowResponse | null>(null);
  const [risks, setRisks] = useState<RisksResponse | null>(null);
  const [accuracy, setAccuracy] = useState<ForecastAccuracy | null>(null);

  const [aiDashboard, setAiDashboard] = useState<AIRadarDashboardResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAiDashboard = useCallback(
    async (bizId: number) => {
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await api.getRadarAIDashboard(bizId, {
          consentToSendToAi: true,
          horizonDays,
          step,
        });
        setAiDashboard(res);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Failed to generate AI radar analysis.');
        setAiDashboard(null);
      } finally {
        setAiLoading(false);
      }
    },
    [horizonDays, step],
  );

  useEffect(() => {
    if (!business) return;
    let active = true;
    const bizId = business.id;

    async function fetchAll() {
      setLoading(true);
      setError(null);
      try {
        const [s, cf, r, fa] = await Promise.all([
          api.getFinancialSummary(bizId, { startDate, endDate }),
          api.getCashFlow(bizId, { horizonDays, step, startDate, endDate }),
          api.getRisks(bizId, { horizonDays }),
          api.getForecastAccuracy(bizId),
        ]);
        if (!active) return;
        setSummary(s);
        setCashFlow(cf);
        setRisks(r);
        setAccuracy(fa);

        const hasRecords =
          s.data_coverage.actual_transactions_count > 0 ||
          s.data_coverage.estimate_transactions_count > 0 ||
          s.data_coverage.pending_obligations_count > 0;

        if (hasRecords) {
          setAiLoading(true);
          setAiError(null);
          try {
            const aiRes = await api.getRadarAIDashboard(bizId, {
              consentToSendToAi: true,
              horizonDays,
              step,
            });
            if (active) setAiDashboard(aiRes);
          } catch (aiErr) {
            if (active) {
              setAiError(
                aiErr instanceof Error ? aiErr.message : 'Failed to generate AI radar analysis.',
              );
              setAiDashboard(null);
            }
          } finally {
            if (active) setAiLoading(false);
          }
        } else {
          setAiDashboard(null);
        }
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
              Create your business profile to start
            </h1>
            <p className="text-sm text-[#5C6B7A] leading-relaxed">
              Add your business name, currency, and starting cash balance, then import a spreadsheet
              or enter transactions to unlock AI forecasts and risk warnings.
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
                Add financial records for {business.name}
              </h2>
              <p className="text-sm text-[#5C6B7A] leading-relaxed">
                Your starting cash balance is{' '}
                <span className="font-semibold text-[#14243A]">
                  {formatMoney(summary.opening_cash_balance, summary.currency)}
                </span>
                . Upload a CSV/Excel file, scan an invoice, or enter transactions to generate your
                AI cash forecast and risk radar.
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

  const projectionChartData = buildAIChartSeries(cashFlow, aiDashboard?.cash_flow_graph_points);

  const aiProjectedEnd =
    projectionChartData.length > 0
      ? projectionChartData[projectionChartData.length - 1].endingCash
      : null;
  const aiLowestCash =
    projectionChartData.length > 0
      ? Math.min(...projectionChartData.map((p) => p.endingCash))
      : null;
  const aiFirstShortfall =
    projectionChartData.find((p) => p.endingCash < 0)?.rawLabel ?? null;

  const monthlyChartData = (cashFlow?.monthly_trends ?? []).map((m) => ({
    month: m.month,
    actualIncome: Number(m.actual_income),
    actualExpenses: Number(m.actual_expenses),
    estimatedNet: Number(m.estimated_income) - Number(m.estimated_expenses),
  }));

  const hasEstimatesInMonthly = monthlyChartData.some((m) => m.estimatedNet !== 0);
  const overduePayablesExceedCash =
    summary !== null && Number(summary.overdue_payables) > Number(summary.current_cash_balance);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[#14243A]">{business.name}</h1>
            {summary && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EEF4F8] border border-slate-200 text-xs font-medium text-[#5C6B7A]">
                {summary.data_coverage.actual_transactions_count} recorded items
                {summary.data_coverage.estimate_transactions_count > 0 &&
                  ` · ${summary.data_coverage.estimate_transactions_count} planned`}
                {summary.data_coverage.pending_obligations_count > 0 &&
                  ` · ${summary.data_coverage.pending_obligations_count} unpaid bills/invoices`}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#148A83]/10 border border-[#148A83]/30 text-xs font-medium text-[#148A83]">
              <Sparkles className="h-3 w-3" />
              AI Powered
            </span>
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
              Clear
            </button>
          )}
          <div className="h-4 w-px bg-slate-200 mx-0.5 hidden sm:block" />
          <select
            aria-label="Forecast length"
            value={horizonDays}
            onChange={(e) => setHorizonDays(Number(e.target.value))}
            className="border border-slate-200 rounded-md px-2 py-1 font-medium text-[#14243A]"
          >
            <option value={30}>Next 30 Days</option>
            <option value={60}>Next 60 Days</option>
            <option value={90}>Next 90 Days</option>
          </select>
          <select
            aria-label="Chart grouping"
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
            title="Print or save PDF report"
            className="no-print inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EEF4F8] text-[#2463A6] font-medium hover:bg-slate-200 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Export Brief
          </button>
          {assistantEnabled && onTriggerVoiceAssistant && (
            <button
              type="button"
              onClick={onTriggerVoiceAssistant}
              className="no-print inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#14243A] text-white font-medium hover:bg-[#1e3454] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#148A83]" />
              3D Voice Explain
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="text-sm text-[#5C6B7A]">Loading cash metrics &amp; AI forecast...</div>
      ) : (
        summary &&
        cashFlow &&
        risks && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Cash on Hand"
                value={formatMoney(summary.current_cash_balance, summary.currency)}
                subtext={`Started with ${formatMoney(summary.opening_cash_balance, summary.currency)}`}
                tooltip="Cash available right now: your starting balance plus all paid income minus all paid expenses up to today."
                highlight={Number(summary.current_cash_balance) < 0 ? 'danger' : 'default'}
              />
              <MetricCard
                label="Net Cash Flow (In − Out)"
                value={formatMoney(summary.net_realized_cash_flow, summary.currency)}
                subtext={`Money in ${formatMoney(summary.realized_income, summary.currency)} · Money out ${formatMoney(summary.realized_expenses, summary.currency)}`}
                tooltip="Total paid money received minus total paid money spent for the selected date range."
                highlight={Number(summary.net_realized_cash_flow) >= 0 ? 'positive' : 'warning'}
              />
              <MetricCard
                label="Bills Due (Next 30 Days)"
                value={formatMoney(summary.upcoming_obligations_30d, summary.currency)}
                subtext={`Next 90 days: ${formatMoney(summary.upcoming_obligations_90d, summary.currency)}`}
                tooltip="Unpaid supplier bills and scheduled payments coming due in the next 30 or 90 days (excludes already past-due bills)."
                highlight={
                  Number(summary.upcoming_obligations_30d) > Number(summary.current_cash_balance)
                    ? 'danger'
                    : 'default'
                }
              />
              <MetricCard
                label="Cash Runway"
                value={
                  summary.estimated_runway_days !== null
                    ? `${summary.estimated_runway_days} days`
                    : summary.runway_status === 'cash_positive'
                      ? 'Self-Sustaining'
                      : 'Needs More History'
                }
                subtext={
                  summary.estimated_runway_days !== null
                    ? 'How long cash lasts at past spending pace'
                    : summary.runway_status === 'cash_positive'
                      ? 'Money coming in covers spending'
                      : 'Needs 2+ months of paid records'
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
                    Money Customers Owe You
                  </p>
                  <p className="text-xl font-bold tabular-nums text-[#148A83] mt-0.5">
                    {formatMoney(summary.outstanding_receivables, summary.currency)}
                  </p>
                  {Number(summary.overdue_receivables) > 0 && (
                    <p className="text-xs font-medium text-rose-700 mt-0.5">
                      Past due: {formatMoney(summary.overdue_receivables, summary.currency)}
                    </p>
                  )}
                </div>
                <div className="h-10 w-px bg-slate-200" />
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A]">
                    Bills You Owe Suppliers
                  </p>
                  <p className="text-xl font-bold tabular-nums text-[#14243A] mt-0.5">
                    {formatMoney(summary.outstanding_payables, summary.currency)}
                  </p>
                  {Number(summary.overdue_payables) > 0 && (
                    <p className="text-xs font-medium text-amber-700 mt-0.5">
                      Past due: {formatMoney(summary.overdue_payables, summary.currency)}
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A]">
                      AI Expected Cash in {horizonDays} Days
                    </p>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#148A83]/10 text-[10px] font-semibold text-[#148A83]">
                      <Sparkles className="h-2.5 w-2.5" />
                      AI Forecast
                    </span>
                  </div>
                  <p
                    className={`text-xl font-bold tabular-nums mt-0.5 ${
                      (aiProjectedEnd ?? 0) < 0 ? 'text-rose-700' : 'text-[#2463A6]'
                    }`}
                  >
                    {aiProjectedEnd !== null
                      ? formatMoney(aiProjectedEnd, cashFlow.currency)
                      : aiLoading
                        ? 'Calculating with AI...'
                        : '—'}
                  </p>
                  <p className="text-xs text-[#5C6B7A] mt-0.5">
                    {aiLowestCash !== null
                      ? `AI lowest point: ${formatMoney(aiLowestCash, cashFlow.currency)}`
                      : 'Generated from your ledger, bills, and invoices'}
                  </p>
                </div>
                {aiFirstShortfall ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('decision-lab')}
                    className="px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    Runs short {formatShortDate(aiFirstShortfall)} &rarr;
                  </button>
                ) : overduePayablesExceedCash ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('interventions')}
                    className="px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    Past-due bills exceed cash &rarr;
                  </button>
                ) : aiProjectedEnd !== null ? (
                  <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                    Positive AI outlook
                  </span>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-[#14243A]">
                        Expected Cash Balance (Next {horizonDays} Days)
                      </h2>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF4F8] text-[10px] font-semibold text-[#2463A6]">
                        <Sparkles className="h-3 w-3" />
                        AI Graph
                      </span>
                    </div>
                    <p className="text-xs text-[#5C6B7A]">
                      AI cash forecast with optimistic-to-pessimistic range based on your real data.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAssumptions((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2463A6] hover:underline cursor-pointer shrink-0"
                  >
                    Details
                    {showAssumptions ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <div className="h-64">
                  {aiLoading && projectionChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-[#5C6B7A]">
                      Generating AI cash-flow graph...
                    </div>
                  ) : projectionChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-rose-700">
                      {aiError ?? 'No AI forecast points returned yet.'}
                    </div>
                  ) : (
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
                        <Area
                          type="monotone"
                          dataKey="confidenceHigh"
                          name="AI Optimistic Case"
                          stroke="none"
                          fill="#2463A6"
                          fillOpacity={0.12}
                        />
                        <Area
                          type="monotone"
                          dataKey="confidenceLow"
                          name="AI Pessimistic Case"
                          stroke="#94A3B8"
                          strokeDasharray="2 2"
                          fill="#FFFFFF"
                          fillOpacity={0.75}
                        />
                        <Line
                          type="monotone"
                          dataKey="endingCash"
                          name="AI Expected Cash"
                          stroke="#2463A6"
                          strokeWidth={2.5}
                          dot={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {aiDashboard?.cash_flow_graph_insight && (
                  <div className="rounded-lg bg-[#EEF4F8]/70 border border-[#2463A6]/20 px-3.5 py-2.5 text-xs text-[#14243A] leading-relaxed flex items-start gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-[#2463A6] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">AI Graph Reading: </span>
                      {aiDashboard.cash_flow_graph_insight}
                    </div>
                  </div>
                )}

                {showAssumptions && (
                  <div className="text-xs text-[#5C6B7A] bg-[#F7F9FB] border border-slate-200 rounded-lg p-3 space-y-3">
                    <ul className="space-y-1 list-disc pl-5">
                      {cashFlow.assumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                    {accuracy && accuracy.matured_count > 0 && (
                      <div className="pt-2 border-t border-slate-200">
                        <p className="font-semibold text-[#14243A] mb-1">
                          Past Forecast Accuracy ({accuracy.matured_count} completed check
                          {accuracy.matured_count > 1 ? 's' : ''})
                        </p>
                        <p className="text-[11px] text-[#5C6B7A]">
                          Average difference vs. actual cash:{' '}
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
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-[#14243A]">
                        Monthly Money In vs. Money Out
                      </h2>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF4F8] text-[10px] font-semibold text-[#2463A6]">
                        <Sparkles className="h-3 w-3" />
                        AI Analyzed
                      </span>
                    </div>
                    <p className="text-xs text-[#5C6B7A]">
                      Paid income compared to paid expenses each month
                      {hasEstimatesInMonthly ? ' (plus planned estimates)' : ''}.
                    </p>
                  </div>
                </div>

                {monthlyChartData.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-sm text-[#5C6B7A]">
                    No monthly transactions recorded in this date range.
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
                          name="Money In (Paid)"
                          fill="#148A83"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="actualExpenses"
                          name="Money Out (Paid)"
                          fill="#14243A"
                          radius={[4, 4, 0, 0]}
                        />
                        {hasEstimatesInMonthly && (
                          <Bar
                            dataKey="estimatedNet"
                            name="Planned Net"
                            fill="#D97706"
                            radius={[4, 4, 0, 0]}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {aiDashboard?.monthly_trend_graph_insight && (
                  <div className="rounded-lg bg-[#EEF4F8]/70 border border-[#2463A6]/20 px-3.5 py-2.5 text-xs text-[#14243A] leading-relaxed flex items-start gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-[#2463A6] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">AI Trend Reading: </span>
                      {aiDashboard.monthly_trend_graph_insight}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-[#2463A6]" />
                  <div>
                    <h2 className="text-base font-semibold text-[#14243A]">
                      AI Resilience Insights &amp; Next Steps
                    </h2>
                    <p className="text-xs text-[#5C6B7A]">
                      Plain-language AI summary, weak spots, and stress tests generated from your real data.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void loadAiDashboard(business.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-[#F7F9FB] text-xs font-semibold text-[#2463A6] hover:bg-[#EEF4F8] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                  {aiLoading ? 'Analyzing with AI...' : 'Refresh AI'}
                </button>
              </div>

              {aiError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
                  {aiError}
                </div>
              )}

              {aiLoading && !aiDashboard ? (
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-4 text-xs text-[#5C6B7A]">
                  Generating AI cash-flow curve, graph readings, and stress-test ideas...
                </div>
              ) : (
                aiDashboard && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-4 space-y-3">
                      <p className="text-sm font-medium text-[#14243A] leading-relaxed">
                        {aiDashboard.executive_summary}
                      </p>
                      {aiDashboard.key_vulnerabilities.length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A] mb-1">
                            Key Weak Spots
                          </p>
                          <ul className="list-disc pl-4 text-xs text-[#14243A] space-y-1">
                            {aiDashboard.key_vulnerabilities.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {aiDashboard.data_gaps.length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B7A] mb-1">
                            Missing Info That Would Sharpen Forecast
                          </p>
                          <ul className="list-disc pl-4 text-xs text-[#5C6B7A] space-y-1">
                            {aiDashboard.data_gaps.map((gap, idx) => (
                              <li key={idx}>{gap}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="text-[11px] text-[#5C6B7A] italic">{aiDashboard.disclaimer}</p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#14243A]">
                        AI-Suggested What-If Scenarios
                      </p>
                      <div className="grid grid-cols-1 gap-2">
                        {aiDashboard.suggested_scenarios.map((sc, idx) => (
                          <div
                            key={idx}
                            className="bg-[#F7F9FB] border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#14243A] truncate">
                                {sc.title}
                              </p>
                              <p className="text-[11px] text-[#5C6B7A]">{sc.rationale}</p>
                            </div>
                            {onTestWhatIfPrompt && (
                              <button
                                type="button"
                                onClick={() => onTestWhatIfPrompt(sc.prompt)}
                                className="text-xs font-semibold text-[#2463A6] hover:underline shrink-0 cursor-pointer"
                              >
                                Test This &rarr;
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-[#2463A6]" />
                  <h2 className="text-base font-semibold text-[#14243A]">
                    Risks &amp; Warnings
                    {aiDashboard && aiDashboard.risk_alerts.length > 0
                      ? ` (${aiDashboard.risk_alerts.length})`
                      : ''}
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF4F8] text-[10px] font-semibold text-[#2463A6]">
                    <Sparkles className="h-3 w-3" />
                    AI Generated
                  </span>
                </div>
                {risks.anomalies.length > 0 && (
                  <span
                    title={risks.anomaly_method_note}
                    className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-medium cursor-help"
                  >
                    {risks.anomalies.length} unusual transaction(s)
                  </span>
                )}
              </div>

              {aiDashboard?.risk_alerts_summary && (
                <div className="rounded-lg bg-[#EEF4F8]/70 border border-[#2463A6]/20 px-4 py-2.5 text-xs text-[#14243A] leading-relaxed flex items-start gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#2463A6] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">AI Priority Summary: </span>
                    {aiDashboard.risk_alerts_summary}
                  </div>
                </div>
              )}

              {aiLoading && !aiDashboard ? (
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-4 text-xs text-[#5C6B7A]">
                  Generating AI risks &amp; warnings from your business context and data...
                </div>
              ) : !aiDashboard ? (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-xs text-rose-700">
                  {aiError ?? 'AI risks & warnings could not be generated.'}
                </div>
              ) : aiDashboard.risk_alerts.length === 0 ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  No late bills, unpaid-invoice risks, or cash shortages flagged by AI for this period.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {aiDashboard.risk_alerts.map((alert) => {
                    const actionPage: PageKey = alert.recommended_action ?? 'decision-lab';
                    const actionLabel = alert.action_label || 'Test in Decision Lab';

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
