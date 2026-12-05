import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  History,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  Area,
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
import { api } from '../services/api';
import type {
  AIStatus,
  Business,
  EventInterpretResponse,
  EventType,
  Scenario,
  ScenarioParameters,
  SuggestedWhatIf,
} from '../types/api';
import { formatMoney, formatShortDate, formatSignedMoney } from '../utils/format';

interface DecisionLabPageProps {
  business: Business | null;
  initialPrompt?: string;
  onSelectScenarioForInterventions?: (scenarioId: number) => void;
}

const EXAMPLE_PROMPTS = [
  'My biggest customer will delay payment by 45 days.',
  'What if my monthly revenue decreases by 25%?',
  'What if my supplier increases prices by 15%?',
  'What if my operational expenses increase by 2000?',
  'What if my agricultural production decreases by 25%?',
  'What if the harvest is delayed by 30 days?',
];

const EVENT_TYPE_OPTIONS: { value: EventType; label: string }[] = [
  { value: 'payment_delay', label: 'Payment Delay' },
  { value: 'revenue_decrease', label: 'Revenue Decrease' },
  { value: 'expense_increase', label: 'Expense Increase' },
  { value: 'unexpected_expense', label: 'Unexpected Expense' },
  { value: 'supplier_price_increase', label: 'Supplier Price Increase' },
  { value: 'production_decrease', label: 'Production / Yield Decrease' },
  { value: 'harvest_delay', label: 'Harvest Delay' },
  { value: 'custom_event', label: 'Custom Event' },
];

const SHOCK_PLAYBOOKS: {
  label: string;
  eventType: EventType;
  delayDays?: string;
  pct?: string;
  amount?: string;
  party?: string;
}[] = [
  {
    label: 'Major Buyer +45d Delay',
    eventType: 'payment_delay',
    delayDays: '45',
    party: 'major_customer',
  },
  { label: 'Harvest Delayed 30d', eventType: 'harvest_delay', delayDays: '30' },
  { label: 'Yield / Output -25%', eventType: 'production_decrease', pct: '25' },
  { label: 'Supplier Prices +20%', eventType: 'supplier_price_increase', pct: '20' },
  { label: 'Equipment Repair 2,000', eventType: 'unexpected_expense', amount: '2000' },
];

export function DecisionLabPage({
  business,
  initialPrompt,
  onSelectScenarioForInterventions,
}: DecisionLabPageProps) {
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [consentToAi, setConsentToAi] = useState(true);

  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [aiSuggestions, setAiSuggestions] = useState<SuggestedWhatIf[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [interpretResult, setInterpretResult] = useState<EventInterpretResponse | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(false);

  // Relevant parameters based on eventType
  const [scenarioName, setScenarioName] = useState('');
  const [eventType, setEventType] = useState<EventType>('payment_delay');
  const [targetCounterparty, setTargetCounterparty] = useState('');
  const [targetCategory, setTargetCategory] = useState('');
  const [direction, setDirection] = useState<'inflow' | 'outflow'>('outflow');
  const [delayDays, setDelayDays] = useState('30');
  const [percentageChange, setPercentageChange] = useState('');
  const [amountChange, setAmountChange] = useState('');
  const [startOffsetDays, setStartOffsetDays] = useState('1');
  const [horizonDays, setHorizonDays] = useState<number>(30);
  const [step, setStep] = useState<'daily' | 'weekly'>('daily');

  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const bizId = business?.id;

    async function load() {
      try {
        const status = await api.getAIStatus();
        if (!active) return;
        setAiStatus(status);
        if (!status.available) {
          setShowBuilder(true);
        }
      } catch {
        if (active) setAiStatus(null);
      }

      if (!bizId) {
        if (active) {
          setScenarios([]);
          setActiveScenario(null);
        }
        return;
      }
      try {
        const list = await api.listScenarios(bizId);
        if (!active) return;
        setScenarios(list);
        setActiveScenario((prev) =>
          prev && list.some((s) => s.id === prev.id)
            ? list.find((s) => s.id === prev.id)!
            : (list[0] ?? null),
        );
      } catch {
        if (active) setScenarios([]);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [business?.id, refreshTick]);

  if (!business) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-[#5C6B7A]">
        Please create or select a business profile in Business Settings first.
      </div>
    );
  }

  const showDelayField = eventType === 'payment_delay' || eventType === 'harvest_delay';
  const showPercentField = eventType !== 'unexpected_expense';
  const showAmountField = eventType !== 'payment_delay' && eventType !== 'harvest_delay';
  const showCounterpartyField =
    eventType === 'payment_delay' || eventType === 'supplier_price_increase';
  const showCategoryField =
    eventType === 'revenue_decrease' ||
    eventType === 'expense_increase' ||
    eventType === 'supplier_price_increase' ||
    eventType === 'production_decrease' ||
    eventType === 'unexpected_expense';
  const showOffsetField = eventType === 'unexpected_expense' || eventType === 'custom_event';

  function applyInterpretedToForm(resp: EventInterpretResponse, rawPrompt: string) {
    const p = resp.interpreted;
    setEventType(p.event_type);
    setTargetCounterparty(p.target_counterparty ?? '');
    setTargetCategory(p.target_category ?? '');
    setDirection(p.direction ?? 'outflow');
    setDelayDays(p.delay_days ? String(p.delay_days) : '');
    setPercentageChange(p.percentage_change ? String(p.percentage_change) : '');
    setAmountChange(p.amount_change ? String(p.amount_change) : '');
    setStartOffsetDays(String(p.start_offset_days ?? 1));
    setScenarioName(rawPrompt.slice(0, 80));
    setShowBuilder(true);
  }

  async function handleSuggestScenarios() {
    if (!business) return;
    setError(null);
    setSuggesting(true);
    try {
      const res = await api.getScenarioAISuggestions(business.id, consentToAi);
      setAiSuggestions(res.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI suggestions.');
    } finally {
      setSuggesting(false);
    }
  }

  async function handleInterpret() {
    if (!business || !prompt.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const resp = await api.interpretEvent(business.id, prompt.trim(), consentToAi);
      setInterpretResult(resp);
      applyInterpretedToForm(resp, prompt.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to interpret event.');
      setShowBuilder(true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulate() {
    if (!business) return;
    setError(null);
    setBusy(true);
    try {
      const params: ScenarioParameters = {
        event_type: eventType,
        target_counterparty: showCounterpartyField ? targetCounterparty.trim() || null : null,
        target_category: showCategoryField ? targetCategory.trim() || null : null,
        direction: eventType === 'custom_event' ? direction : null,
        delay_days: showDelayField && delayDays ? Number(delayDays) : null,
        percentage_change: showPercentField && percentageChange ? percentageChange : null,
        amount_change: showAmountField && amountChange ? amountChange : null,
        start_offset_days: showOffsetField ? Number(startOffsetDays || 1) : 1,
      };
      const created = await api.createScenario(business.id, {
        scenario_name:
          scenarioName.trim() ||
          prompt.trim().slice(0, 80) ||
          `${eventType.replace(/_/g, ' ')} simulation`,
        description: prompt.trim() || `${eventType} (${horizonDays}d)`,
        parameters: params,
        horizon_days: horizonDays,
        step,
      });
      setActiveScenario(created);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExplain() {
    if (!activeScenario) return;
    setError(null);
    setExplaining(true);
    try {
      const explanation = await api.explainScenario(activeScenario.id, consentToAi);
      setActiveScenario({ ...activeScenario, ai_explanation: explanation });
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI explanation.');
    } finally {
      setExplaining(false);
    }
  }

  const chartData = activeScenario
    ? activeScenario.baseline_results.projection.map((b, idx) => {
        const st = activeScenario.scenario_results.projection[idx];
        return {
          label: formatShortDate(b.period_label),
          rawLabel: b.period_label,
          baselineCash: Number(b.ending_cash),
          stressedCash: Number(st?.ending_cash ?? b.ending_cash),
          p10Cash:
            st?.confidence_low !== undefined && st?.confidence_low !== null
              ? Number(st.confidence_low)
              : undefined,
          p90Cash:
            st?.confidence_high !== undefined && st?.confidence_high !== null
              ? Number(st.confidence_high)
              : undefined,
        };
      })
    : [];

  const hasSensitivityBand = chartData.some(
    (d) => d.p10Cash !== undefined && d.p90Cash !== undefined,
  );

  function applyPlaybook(pb: (typeof SHOCK_PLAYBOOKS)[number]) {
    setEventType(pb.eventType);
    setScenarioName(pb.label);
    setTargetCounterparty(pb.party ?? '');
    setDelayDays(pb.delayDays ?? '');
    setPercentageChange(pb.pct ?? '');
    setAmountChange(pb.amount ?? '');
    setShowBuilder(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14243A]">What-if Decision Lab</h1>
          <p className="text-sm text-[#5C6B7A]">
            Model unexpected business events and compare cash-flow outcomes for {business.name}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#14243A] hover:bg-slate-50 cursor-pointer"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {showBuilder ? 'Hide Parameter Builder' : 'Configure Parameters'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
          <MessageSquare className="h-4 w-4 text-[#2463A6]" />
          <h2>Describe a Business Event</h2>
        </div>

        <textarea
          rows={2}
          placeholder="e.g. My biggest customer will delay payment by 45 days..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2463A6]"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase text-[#5C6B7A] mr-1">
            Shock Playbooks:
          </span>
          {SHOCK_PLAYBOOKS.map((pb) => (
            <button
              key={pb.label}
              type="button"
              onClick={() => applyPlaybook(pb)}
              className="text-xs px-2.5 py-1 rounded-full bg-[#14243A]/5 border border-slate-200 text-[#14243A] hover:border-[#2463A6] hover:bg-[#EEF4F8] cursor-pointer transition-colors"
            >
              {pb.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setPrompt(ex)}
              className="text-xs px-2.5 py-1 rounded-full bg-[#EEF4F8] text-[#2463A6] hover:bg-slate-200 cursor-pointer transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-[#5C6B7A] cursor-pointer">
            <input
              type="checkbox"
              checked={consentToAi}
              onChange={(e) => setConsentToAi(e.target.checked)}
            />
            Allow sending scenario description to external AI
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={suggesting || !consentToAi || aiStatus?.available === false}
              onClick={() => void handleSuggestScenarios()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#14243A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#148A83]" />
              {suggesting ? 'Thinking...' : 'Suggest Tests from My Data'}
            </button>
            <button
              type="button"
              disabled={busy || !prompt.trim() || !consentToAi || aiStatus?.available === false}
              onClick={() => void handleInterpret()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2463A6] text-white text-sm font-medium hover:bg-[#1b4e84] disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              {busy ? 'Interpreting...' : 'Interpret with AI'}
            </button>
          </div>
        </div>

        {aiSuggestions.length > 0 && (
          <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3 space-y-2">
            <p className="text-xs font-semibold text-[#14243A]">
              AI-Suggested Stress Tests (based on your business data):
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {aiSuggestions.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(s.prompt)}
                  className="text-left bg-white border border-slate-200 hover:border-[#2463A6] rounded-lg p-2.5 space-y-1 cursor-pointer"
                >
                  <p className="text-xs font-semibold text-[#2463A6]">{s.title}</p>
                  <p className="text-[11px] text-[#5C6B7A]">{s.rationale}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {interpretResult && !interpretResult.ready_to_simulate && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-1 text-xs text-amber-900">
            <p className="font-semibold">Clarification needed before simulation:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              {interpretResult.interpreted.clarification_questions.map((q, idx) => (
                <li key={idx}>{q}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {showBuilder && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
          <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
            <FlaskConical className="h-4 w-4 text-[#148A83]" />
            <h2>Scenario Parameters</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Scenario Name
              </label>
              <input
                type="text"
                value={scenarioName}
                onChange={(e) => setScenarioName(e.target.value)}
                placeholder="e.g. Major customer 45-day payment delay"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Event Type</label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as EventType)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {EVENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {showCounterpartyField && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  {eventType === 'payment_delay' ? 'Customer (Optional)' : 'Supplier (Optional)'}
                </label>
                <input
                  type="text"
                  value={targetCounterparty}
                  onChange={(e) => setTargetCounterparty(e.target.value)}
                  placeholder="major_customer or exact name"
                  list="known-parties"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {interpretResult && (
                  <datalist id="known-parties">
                    {[
                      ...interpretResult.available_customers,
                      ...interpretResult.available_suppliers,
                    ].map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                )}
              </div>
            )}

            {showCategoryField && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Category (Optional)
                </label>
                <input
                  type="text"
                  value={targetCategory}
                  onChange={(e) => setTargetCategory(e.target.value)}
                  placeholder="All categories if blank"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            {eventType === 'custom_event' && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Direction</label>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as 'inflow' | 'outflow')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="outflow">Outflow (Expense)</option>
                  <option value="inflow">Inflow (Income)</option>
                </select>
              </div>
            )}

            {showDelayField && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Delay (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={delayDays}
                  onChange={(e) => setDelayDays(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            {showPercentField && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  {eventType === 'harvest_delay'
                    ? 'Optional Yield Drop (%)'
                    : 'Percentage Change (%)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={percentageChange}
                  onChange={(e) => setPercentageChange(e.target.value)}
                  placeholder="e.g. 25"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            {showAmountField && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Fixed Amount ({business.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={amountChange}
                  onChange={(e) => setAmountChange(e.target.value)}
                  placeholder="e.g. 2000"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            {showOffsetField && (
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Occurs In (Days from today)
                </label>
                <input
                  type="number"
                  min="0"
                  value={startOffsetDays}
                  onChange={(e) => setStartOffsetDays(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Forecast Horizon &amp; Step
              </label>
              <div className="flex gap-2">
                <select
                  value={horizonDays}
                  onChange={(e) => setHorizonDays(Number(e.target.value))}
                  className="flex-1 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                >
                  <option value={30}>30 days</option>
                  <option value={60}>60 days</option>
                  <option value={90}>90 days</option>
                </select>
                <select
                  value={step}
                  onChange={(e) => setStep(e.target.value as 'daily' | 'weekly')}
                  className="flex-1 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSimulate()}
              className="px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Simulating...' : 'Simulate Scenario'}
            </button>
          </div>
        </div>
      )}

      {activeScenario && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#14243A]">
                    {activeScenario.scenario_name}
                  </h2>
                  <p className="text-xs text-[#5C6B7A]">
                    {activeScenario.horizon_days}-day simulation ({activeScenario.step}) &middot;{' '}
                    {activeScenario.event_type.replace(/_/g, ' ')}
                  </p>
                </div>

                {onSelectScenarioForInterventions && (
                  <button
                    type="button"
                    onClick={() => onSelectScenarioForInterventions(activeScenario.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2463A6] text-white text-xs font-medium hover:bg-[#1b4e84] cursor-pointer"
                  >
                    Compare Interventions
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Baseline Ending</p>
                  <p className="text-base font-bold tabular-nums text-[#148A83]">
                    {formatMoney(activeScenario.baseline_results.ending_cash, business.currency)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Stressed Ending</p>
                  <p
                    className={`text-base font-bold tabular-nums ${
                      Number(activeScenario.scenario_results.ending_cash) < 0
                        ? 'text-rose-700'
                        : 'text-[#14243A]'
                    }`}
                  >
                    {formatMoney(activeScenario.scenario_results.ending_cash, business.currency)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Net Impact</p>
                  <p
                    className={`text-base font-bold tabular-nums ${
                      Number(activeScenario.comparison.ending_cash_delta) < 0
                        ? 'text-rose-700'
                        : 'text-[#148A83]'
                    }`}
                  >
                    {formatSignedMoney(
                      activeScenario.comparison.ending_cash_delta,
                      business.currency,
                    )}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Shortfall Starts</p>
                  <p className="text-sm font-bold text-[#14243A]">
                    {activeScenario.scenario_results.first_shortfall_date
                      ? formatShortDate(activeScenario.scenario_results.first_shortfall_date)
                      : 'No shortfall'}
                  </p>
                </div>
              </div>

              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(val) => formatMoney(Number(val), business.currency)}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.rawLabel ?? ''}
                    />
                    <Legend />
                    <ReferenceLine y={0} stroke="#DC2626" strokeDasharray="4 4" />
                    {hasSensitivityBand && (
                      <>
                        <Area
                          type="monotone"
                          dataKey="p90Cash"
                          name="P90 Optimistic"
                          stroke="none"
                          fill="#DC2626"
                          fillOpacity={0.08}
                        />
                        <Area
                          type="monotone"
                          dataKey="p10Cash"
                          name="P10 Stress Bound"
                          stroke="#F87171"
                          strokeDasharray="2 2"
                          fill="#FFFFFF"
                          fillOpacity={0.65}
                        />
                      </>
                    )}
                    <Line
                      type="monotone"
                      dataKey="baselineCash"
                      name="Baseline Cash"
                      stroke="#148A83"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="stressedCash"
                      name="Stressed Cash"
                      stroke="#DC2626"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {activeScenario.sensitivity && (
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#5C6B7A]">{activeScenario.sensitivity.note}</span>
                  <span className="font-semibold tabular-nums text-[#14243A]">
                    P10–P90 Ending: {formatMoney(activeScenario.sensitivity.p10_ending_cash, business.currency)} to{' '}
                    {formatMoney(activeScenario.sensitivity.p90_ending_cash, business.currency)}
                  </span>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowAssumptions((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2463A6] hover:underline cursor-pointer"
                >
                  Simulation assumptions ({activeScenario.assumptions.length})
                  {showAssumptions ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                {showAssumptions && (
                  <ul className="mt-2 text-xs text-[#5C6B7A] bg-[#F7F9FB] border border-slate-200 rounded-lg p-3 space-y-1 list-disc pl-6">
                    {activeScenario.assumptions.map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-[#14243A]">
                  AI Financial Explanation
                </h3>
                <button
                  type="button"
                  disabled={explaining || !consentToAi || aiStatus?.available === false}
                  onClick={() => void handleExplain()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14243A] text-white text-xs font-medium hover:bg-[#1e3454] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {explaining
                    ? 'Generating...'
                    : activeScenario.ai_explanation
                      ? 'Regenerate Explanation'
                      : 'Explain Results with AI'}
                </button>
              </div>

              {activeScenario.ai_explanation ? (
                <div className="space-y-3 text-sm">
                  <p className="text-[#14243A] leading-relaxed">
                    {activeScenario.ai_explanation.summary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-[#F7F9FB] p-3 border border-slate-200">
                      <p className="font-semibold text-[#14243A] mb-1">Pressure Timing</p>
                      <p className="text-[#5C6B7A]">
                        {activeScenario.ai_explanation.pressure_timing}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#F7F9FB] p-3 border border-slate-200">
                      <p className="font-semibold text-[#14243A] mb-1">Why It Matters</p>
                      <p className="text-[#5C6B7A]">
                        {activeScenario.ai_explanation.why_it_matters}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#5C6B7A]">
                  {aiStatus?.available
                    ? 'Generate a plain-language summary based on the calculated figures above.'
                    : 'AI narrative explanations are currently unavailable.'}
                </p>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit shadow-2xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#14243A]">
              <History className="h-4 w-4 text-[#2463A6]" />
              <h3>Scenario History ({scenarios.length})</h3>
            </div>
            <div className="space-y-2 max-h-[32rem] overflow-y-auto">
              {scenarios.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveScenario(s)}
                  className={`w-full text-left p-3 rounded-lg border text-xs space-y-1 cursor-pointer transition-colors ${
                    activeScenario.id === s.id
                      ? 'bg-[#EEF4F8] border-[#2463A6]'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-semibold text-[#14243A] truncate">{s.scenario_name}</div>
                  <div className="text-[#5C6B7A] flex items-center justify-between gap-2">
                    <span>
                      {s.horizon_days}d &middot; {s.event_type.replace(/_/g, ' ')}
                    </span>
                    <span
                      className={`tabular-nums font-semibold ${
                        Number(s.scenario_results.ending_cash) < 0
                          ? 'text-rose-700'
                          : 'text-[#148A83]'
                      }`}
                    >
                      {formatMoney(s.scenario_results.ending_cash, business.currency)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
