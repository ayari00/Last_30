import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  History,
  MessageSquare,
  RefreshCw,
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
  AIScenarioTrajectoryPoint,
  Business,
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
  onActiveScenarioChange?: (scenarioId: number | null) => void;
  assistantEnabled?: boolean;
  onTriggerVoiceAssistant?: () => void;
}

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

function buildScenarioChartData(
  scenario: Scenario | null,
  aiPoints: AIScenarioTrajectoryPoint[],
) {
  if (!scenario) return [];
  const basePts = scenario.baseline_results.projection;
  const stressPts = scenario.scenario_results.projection;

  const aiByLabel = new Map<
    string,
    { base: number; stress: number; low: number; high: number }
  >();
  for (const pt of aiPoints) {
    const base = Number(pt.baseline_cash);
    const stress = Number(pt.stressed_cash);
    const low = Number(pt.low_cash);
    const high = Number(pt.high_cash);
    if (!Number.isNaN(base) && !Number.isNaN(stress) && !Number.isNaN(low) && !Number.isNaN(high)) {
      aiByLabel.set(pt.period_label, { base, stress, low, high });
    }
  }

  const matchedIndices: number[] = [];
  basePts.forEach((p, idx) => {
    if (aiByLabel.has(p.period_label)) matchedIndices.push(idx);
  });

  const interpolateAi = (idx: number) => {
    if (matchedIndices.length === 0) return null;
    const direct = aiByLabel.get(basePts[idx].period_label);
    if (direct) return direct;
    if (matchedIndices.length === 1) return aiByLabel.get(basePts[matchedIndices[0]].period_label) ?? null;
    if (idx <= matchedIndices[0]) return aiByLabel.get(basePts[matchedIndices[0]].period_label) ?? null;
    const last = matchedIndices[matchedIndices.length - 1];
    if (idx >= last) return aiByLabel.get(basePts[last].period_label) ?? null;
    for (let k = 0; k < matchedIndices.length - 1; k += 1) {
      const l = matchedIndices[k];
      const r = matchedIndices[k + 1];
      if (idx >= l && idx <= r) {
        const lv = aiByLabel.get(basePts[l].period_label);
        const rv = aiByLabel.get(basePts[r].period_label);
        if (!lv || !rv) return null;
        const t = r === l ? 0 : (idx - l) / (r - l);
        return {
          base: Number((lv.base + (rv.base - lv.base) * t).toFixed(2)),
          stress: Number((lv.stress + (rv.stress - lv.stress) * t).toFixed(2)),
          low: Number((lv.low + (rv.low - lv.low) * t).toFixed(2)),
          high: Number((lv.high + (rv.high - lv.high) * t).toFixed(2)),
        };
      }
    }
    return null;
  };

  return basePts.map((b, idx) => {
    const st = stressPts[idx];
    const aiVal = interpolateAi(idx);
    return {
      label: formatShortDate(b.period_label),
      rawLabel: b.period_label,
      baselineCash: aiVal ? aiVal.base : Number(b.ending_cash),
      stressedCash: aiVal ? aiVal.stress : Number(st?.ending_cash ?? b.ending_cash),
      p10Cash: aiVal
        ? aiVal.low
        : st?.confidence_low !== undefined && st?.confidence_low !== null
          ? Number(st.confidence_low)
          : undefined,
      p90Cash: aiVal
        ? aiVal.high
        : st?.confidence_high !== undefined && st?.confidence_high !== null
          ? Number(st.confidence_high)
          : undefined,
      isAiCurve: aiVal !== null,
    };
  });
}

export function DecisionLabPage({
  business,
  initialPrompt,
  onSelectScenarioForInterventions,
  onActiveScenarioChange,
  assistantEnabled = false,
  onTriggerVoiceAssistant,
}: DecisionLabPageProps) {
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [aiSuggestions, setAiSuggestions] = useState<SuggestedWhatIf[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [clarificationQuestions, setClarificationQuestions] = useState<string[]>([]);

  const [showBuilder, setShowBuilder] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(false);

  // Optional manual parameter builder state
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
  const [aiGraphPoints, setAiGraphPoints] = useState<AIScenarioTrajectoryPoint[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSuggestions = useCallback(async (bizId: number) => {
    setSuggesting(true);
    setSuggestionsError(null);
    try {
      const res = await api.getScenarioAISuggestions(bizId, true);
      setAiSuggestions(res.suggestions);
    } catch (err) {
      setSuggestionsError(
        err instanceof Error ? err.message : 'Unable to load AI scenario ideas.',
      );
      setAiSuggestions([]);
    } finally {
      setSuggesting(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bizId = business?.id;

    async function load() {
      if (!bizId) {
        setScenarios([]);
        setActiveScenario(null);
        setAiSuggestions([]);
        return;
      }
      try {
        const list = await api.listScenarios(bizId);
        if (!active) return;
        setScenarios(list);
        setActiveScenario((prev) => {
          const chosen =
            prev && list.some((s) => s.id === prev.id)
              ? list.find((s) => s.id === prev.id)!
              : (list[0] ?? null);
          onActiveScenarioChange?.(chosen?.id ?? null);
          return chosen;
        });
      } catch {
        if (active) setScenarios([]);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [business?.id, refreshTick, onActiveScenarioChange]);

  useEffect(() => {
    let active = true;
    const bizId = business?.id;
    if (!bizId) return;

    api
      .getScenarioAISuggestions(bizId, true)
      .then((res) => {
        if (active) {
          setSuggestionsError(null);
          setAiSuggestions(res.suggestions);
        }
      })
      .catch((err) => {
        if (active) {
          setSuggestionsError(
            err instanceof Error ? err.message : 'Unable to load AI scenario ideas.',
          );
          setAiSuggestions([]);
        }
      });

    return () => {
      active = false;
    };
  }, [business?.id]);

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

  function syncBuilderFromParameters(p: ScenarioParameters, rawPrompt: string) {
    setEventType(p.event_type);
    setTargetCounterparty(p.target_counterparty ?? '');
    setTargetCategory(p.target_category ?? '');
    setDirection(p.direction ?? 'outflow');
    setDelayDays(p.delay_days ? String(p.delay_days) : '');
    setPercentageChange(p.percentage_change ? String(p.percentage_change) : '');
    setAmountChange(p.amount_change ? String(p.amount_change) : '');
    setStartOffsetDays(String(p.start_offset_days ?? 1));
    setScenarioName(rawPrompt.slice(0, 80));
  }

  async function runDirectAISimulation(textPrompt: string) {
    if (!business || !textPrompt.trim()) return;
    setError(null);
    setClarificationQuestions([]);
    setBusy(true);
    try {
      const resp = await api.directAISimulate(business.id, {
        prompt: textPrompt.trim(),
        horizonDays,
        step,
      });
      syncBuilderFromParameters(resp.interpreted, textPrompt.trim());

      if (resp.status === 'needs_clarification' || !resp.scenario) {
        setClarificationQuestions(resp.interpreted.clarification_questions);
        return;
      }

      setShowBuilder(false);
      setActiveScenario(resp.scenario);
      onActiveScenarioChange?.(resp.scenario.id);
      setAiGraphPoints(resp.ai_graph_points);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run AI simulation.');
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSimulate() {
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
      setAiGraphPoints([]);
      setActiveScenario(created);
      onActiveScenarioChange?.(created.id);
      setRefreshTick((t) => t + 1);
      try {
        const explanation = await api.explainScenario(created.id, true);
        setActiveScenario({ ...created, ai_explanation: explanation });
        setRefreshTick((t) => t + 1);
      } catch {
        // Keep simulated scenario even if explanation fails
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateExplanation() {
    if (!activeScenario) return;
    setError(null);
    setExplaining(true);
    try {
      const explanation = await api.explainScenario(activeScenario.id, true);
      setActiveScenario({ ...activeScenario, ai_explanation: explanation });
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI explanation.');
    } finally {
      setExplaining(false);
    }
  }

  const chartData = buildScenarioChartData(activeScenario, aiGraphPoints);
  const usingAiTrajectory = chartData.some((d) => d.isAiCurve);
  const hasSensitivityBand = chartData.some(
    (d) => d.p10Cash !== undefined && d.p90Cash !== undefined,
  );

  const severityBadge = activeScenario?.ai_explanation?.risk_severity;
  const severityClasses =
    severityBadge === 'critical' || severityBadge === 'high'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : severityBadge === 'moderate'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14243A]">What-if Decision Lab</h1>
          <p className="text-sm text-[#5C6B7A]">
            Type any business shock in plain language and get an instant AI + Monte Carlo stress test for {business.name}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {assistantEnabled && onTriggerVoiceAssistant && (
            <button
              type="button"
              onClick={onTriggerVoiceAssistant}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#14243A] text-white text-xs font-medium hover:bg-[#1e3454] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#148A83]" />
              3D Voice Explain
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowBuilder((prev) => !prev)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#14243A] hover:bg-slate-50 cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {showBuilder ? 'Hide Manual Parameters' : 'Adjust Parameters Manually'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
            <MessageSquare className="h-4 w-4 text-[#2463A6]" />
            <h2>Ask &ldquo;What If...&rdquo;</h2>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EEF4F8] text-[11px] font-semibold text-[#2463A6]">
            <Sparkles className="h-3 w-3" />
            Direct AI + 250-Trial Monte Carlo
          </span>
        </div>

        <textarea
          rows={2}
          placeholder="e.g. What if OliveExport delays payment by 45 days while our MillCoop bill comes due?"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && prompt.trim() && !busy) {
              void runDirectAISimulation(prompt);
            }
          }}
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2463A6]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Simulation horizon"
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-[#F7F9FB] px-2.5 py-1.5 text-xs font-medium text-[#14243A]"
            >
              <option value={30}>Next 30 Days</option>
              <option value={60}>Next 60 Days</option>
              <option value={90}>Next 90 Days</option>
            </select>
            <select
              aria-label="Chart step"
              value={step}
              onChange={(e) => setStep(e.target.value as 'daily' | 'weekly')}
              className="rounded-lg border border-slate-200 bg-[#F7F9FB] px-2.5 py-1.5 text-xs font-medium text-[#14243A]"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
            <button
              type="button"
              disabled={suggesting}
              onClick={() => void loadSuggestions(business.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#5C6B7A] hover:text-[#14243A] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${suggesting ? 'animate-spin' : ''}`} />
              {suggesting ? 'Generating AI ideas...' : 'Refresh AI Ideas'}
            </button>
          </div>

          <button
            type="button"
            disabled={busy || !prompt.trim()}
            onClick={() => void runDirectAISimulation(prompt)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2463A6] text-white text-sm font-semibold hover:bg-[#1b4e84] disabled:opacity-50 cursor-pointer shadow-xs"
          >
            <Sparkles className="h-4 w-4" />
            {busy ? 'Running AI Simulation...' : 'Simulate with AI'}
          </button>
        </div>

        {suggestionsError && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
            {suggestionsError}
          </div>
        )}

        {aiSuggestions.length > 0 && (
          <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3 space-y-2">
            <p className="text-xs font-semibold text-[#14243A]">
              AI-Generated Tests From Your Data (click to simulate directly):
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {aiSuggestions.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPrompt(s.prompt);
                    void runDirectAISimulation(s.prompt);
                  }}
                  className="text-left bg-white border border-slate-200 hover:border-[#2463A6] rounded-lg p-3 space-y-1 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <p className="text-xs font-semibold text-[#2463A6]">{s.title}</p>
                  <p className="text-[11px] text-[#5C6B7A] leading-snug">{s.rationale}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {clarificationQuestions.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-1 text-xs text-amber-900">
            <p className="font-semibold">Add a quick detail to your prompt to simulate directly:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              {clarificationQuestions.map((q, idx) => (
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
            <h2>Manual Scenario Parameters</h2>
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
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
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
                  <option value="outflow">Money Out (Expense)</option>
                  <option value="inflow">Money In (Income)</option>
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
                  Starts In (Days from today)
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
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleManualSimulate()}
              className="px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Simulating...' : 'Run Manual Simulation'}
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
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-[#14243A]">
                      {activeScenario.scenario_name}
                    </h2>
                    {usingAiTrajectory && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF4F8] text-[10px] font-semibold text-[#2463A6]">
                        <Sparkles className="h-3 w-3" />
                        AI + Monte Carlo
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#5C6B7A]">
                    {activeScenario.horizon_days}-day forecast ({activeScenario.step}) &middot;{' '}
                    {activeScenario.event_type.replace(/_/g, ' ')}
                  </p>
                </div>

                {onSelectScenarioForInterventions && (
                  <button
                    type="button"
                    onClick={() => onSelectScenarioForInterventions(activeScenario.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2463A6] text-white text-xs font-medium hover:bg-[#1b4e84] cursor-pointer"
                  >
                    Compare Action Plans
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Normal Ending Cash</p>
                  <p className="text-base font-bold tabular-nums text-[#148A83]">
                    {formatMoney(activeScenario.baseline_results.ending_cash, business.currency)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Cash Under Scenario</p>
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
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Net Cash Impact</p>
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
                  <p className="text-[11px] uppercase text-[#5C6B7A]">Cash Runs Short</p>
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
                          name="Best-Case Bound (P90)"
                          stroke="none"
                          fill="#DC2626"
                          fillOpacity={0.08}
                        />
                        <Area
                          type="monotone"
                          dataKey="p10Cash"
                          name="Worst-Case Bound (P10)"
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
                      name="Normal Cash"
                      stroke="#148A83"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="stressedCash"
                      name="Stressed Cash (Under Shock)"
                      stroke="#DC2626"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {activeScenario.ai_explanation?.graph_insight && (
                <div className="rounded-lg bg-[#EEF4F8]/70 border border-[#2463A6]/20 px-3.5 py-2.5 text-xs text-[#14243A] leading-relaxed flex items-start gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#2463A6] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">AI Graph Reading: </span>
                    {activeScenario.ai_explanation.graph_insight}
                  </div>
                </div>
              )}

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
                  Simulation details ({activeScenario.assumptions.length})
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

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#2463A6]" />
                  <h3 className="text-base font-semibold text-[#14243A]">
                    AI Deep Risk &amp; Impact Analysis
                  </h3>
                  {severityBadge && (
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${severityClasses}`}
                    >
                      {severityBadge} risk
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={explaining}
                  onClick={() => void handleRegenerateExplanation()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-[#F7F9FB] text-xs font-semibold text-[#2463A6] hover:bg-[#EEF4F8] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${explaining ? 'animate-spin' : ''}`} />
                  {explaining ? 'Analyzing...' : 'Refresh AI Analysis'}
                </button>
              </div>

              {activeScenario.ai_explanation ? (
                <div className="space-y-4 text-sm">
                  <p className="text-[#14243A] leading-relaxed font-medium">
                    {activeScenario.ai_explanation.summary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-[#F7F9FB] p-3 border border-slate-200">
                      <p className="font-semibold text-[#14243A] mb-1">When Cash Feels the Pinch</p>
                      <p className="text-[#5C6B7A]">
                        {activeScenario.ai_explanation.pressure_timing}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#F7F9FB] p-3 border border-slate-200">
                      <p className="font-semibold text-[#14243A] mb-1">Business Impact</p>
                      <p className="text-[#5C6B7A]">
                        {activeScenario.ai_explanation.why_it_matters}
                      </p>
                    </div>
                  </div>

                  {activeScenario.ai_explanation.cascading_effects &&
                    activeScenario.ai_explanation.cascading_effects.length > 0 && (
                      <div className="rounded-lg bg-rose-50/50 border border-rose-200 p-3.5 text-xs space-y-1.5">
                        <p className="font-semibold text-rose-900">
                          Ripple Effects (What Else Could Break)
                        </p>
                        <ul className="list-disc pl-4 text-rose-800 space-y-1">
                          {activeScenario.ai_explanation.cascading_effects.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {activeScenario.ai_explanation.mitigation_actions &&
                    activeScenario.ai_explanation.mitigation_actions.length > 0 && (
                      <div className="rounded-lg bg-emerald-50/60 border border-emerald-200 p-3.5 text-xs space-y-1.5">
                        <p className="font-semibold text-emerald-900">
                          Recommended Next Moves
                        </p>
                        <ul className="list-disc pl-4 text-emerald-800 space-y-1">
                          {activeScenario.ai_explanation.mitigation_actions.map((act, idx) => (
                            <li key={idx}>{act}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              ) : (
                <p className="text-xs text-[#5C6B7A]">
                  Click &ldquo;Refresh AI Analysis&rdquo; to generate the deep AI breakdown for this saved scenario.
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
                  onClick={() => {
                    setAiGraphPoints([]);
                    setActiveScenario(s);
                    onActiveScenarioChange?.(s.id);
                  }}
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
