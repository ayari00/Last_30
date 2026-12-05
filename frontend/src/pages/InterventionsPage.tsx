import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Award,
  CalendarCheck,
  GitCompare,
  Layers,
  PlusCircle,
  Printer,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import type {
  AIInterventionRecommendation,
  AIStatus,
  Business,
  InterventionCatalogItem,
  InterventionListResponse,
  InterventionParameters,
  InterventionType,
  Scenario,
} from '../types/api';
import { formatMoney, formatShortDate, formatSignedMoney } from '../utils/format';

interface InterventionsPageProps {
  business: Business | null;
  initialScenarioId?: number | null;
}

const LINE_COLORS = ['#2463A6', '#D97706', '#7C3AED', '#0284C7', '#0F766E'];

export function InterventionsPage({ business, initialScenarioId }: InterventionsPageProps) {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState<number | null>(
    initialScenarioId ?? null,
  );
  const [catalog, setCatalog] = useState<InterventionCatalogItem[]>([]);
  const [comparison, setComparison] = useState<InterventionListResponse | null>(null);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [aiRecommendation, setAiRecommendation] = useState<AIInterventionRecommendation | null>(
    null,
  );
  const [consentToAi, setConsentToAi] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  // Builder form
  const [interventionType, setInterventionType] =
    useState<InterventionType>('delay_supplier_payment');
  const [customName, setCustomName] = useState('');
  const [daysShifted, setDaysShifted] = useState('20');
  const [percentage, setPercentage] = useState('30');
  const [fixedAmount, setFixedAmount] = useState('2000');
  const [advanceOffsetDays, setAdvanceOffsetDays] = useState('3');
  const [targetCounterparty, setTargetCounterparty] = useState('');
  const [targetCategory, setTargetCategory] = useState('');
  const [financingCostPct, setFinancingCostPct] = useState('4');

  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bundleQueue, setBundleQueue] = useState<InterventionParameters[]>([]);

  useEffect(() => {
    let active = true;
    const bizId = business?.id;

    async function loadBase() {
      try {
        const [cat, status] = await Promise.all([
          api.getInterventionCatalog(),
          api.getAIStatus(),
        ]);
        if (!active) return;
        setCatalog(cat);
        setAiStatus(status);
      } catch {
        if (active) setCatalog([]);
      }

      if (!bizId) {
        if (active) {
          setScenarios([]);
          setSelectedScenarioId(null);
        }
        return;
      }

      try {
        const list = await api.listScenarios(bizId);
        if (!active) return;
        setScenarios(list);
        if (initialScenarioId && list.some((s) => s.id === initialScenarioId)) {
          setSelectedScenarioId(initialScenarioId);
        } else if (list.length > 0) {
          setSelectedScenarioId((prev) =>
            prev && list.some((s) => s.id === prev) ? prev : list[0].id,
          );
        } else {
          setSelectedScenarioId(null);
        }
      } catch {
        if (active) setScenarios([]);
      }
    }

    void loadBase();
    return () => {
      active = false;
    };
  }, [business?.id, initialScenarioId]);

  useEffect(() => {
    let active = true;
    async function loadComp() {
      if (!selectedScenarioId) {
        if (active) setComparison(null);
        return;
      }
      try {
        const res = await api.listInterventions(selectedScenarioId);
        if (active) setComparison(res);
      } catch {
        if (active) setComparison(null);
      }
    }
    void loadComp();
    return () => {
      active = false;
    };
  }, [selectedScenarioId, refreshTick]);

  if (!business) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-[#5C6B7A]">
        Please create or select a business profile in Business Settings first.
      </div>
    );
  }

  if (scenarios.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl space-y-3 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-[#EEF4F8] text-[#148A83] flex items-center justify-center">
            <GitCompare className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#14243A]">Intervention Comparator</h1>
            <p className="text-xs text-[#5C6B7A]">Active business: {business.name}</p>
          </div>
        </div>
        <p className="text-sm text-[#5C6B7A]">
          No scenarios have been simulated yet. Run a scenario in{' '}
          <span className="font-semibold text-[#14243A]">What-if Decision Lab</span> first, then
          return here to compare corrective actions side-by-side.
        </p>
      </div>
    );
  }

  const activeCatalogItem = catalog.find((c) => c.intervention_type === interventionType) ?? null;

  async function applyPreset(
    presetType: InterventionType,
    presetName: string,
    opts: { days?: number; pct?: string; amount?: string },
  ) {
    if (!selectedScenarioId) return;
    setError(null);
    setBusy(true);
    try {
      await api.createIntervention(selectedScenarioId, {
        name: presetName,
        parameters: {
          intervention_type: presetType,
          days_shifted: opts.days ?? null,
          percentage: opts.pct ?? null,
          fixed_amount: opts.amount ?? null,
          advance_offset_days: 3,
        },
      });
      setAiRecommendation(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate intervention.');
    } finally {
      setBusy(false);
    }
  }

  function buildCurrentParams(): InterventionParameters {
    return {
      intervention_type: interventionType,
      days_shifted:
        activeCatalogItem?.supports_days_shifted && daysShifted ? Number(daysShifted) : null,
      percentage: activeCatalogItem?.supports_percentage && percentage ? percentage : null,
      fixed_amount: activeCatalogItem?.supports_fixed_amount && fixedAmount ? fixedAmount : null,
      advance_offset_days: Number(advanceOffsetDays || 3),
      target_counterparty:
        activeCatalogItem?.supports_target_counterparty && targetCounterparty.trim()
          ? targetCounterparty.trim()
          : null,
      target_category:
        activeCatalogItem?.supports_target_category && targetCategory.trim()
          ? targetCategory.trim()
          : null,
      financing_cost_pct:
        interventionType === 'explore_short_term_financing' && financingCostPct
          ? financingCostPct
          : null,
    };
  }

  async function applySurvivalBundlePreset() {
    if (!selectedScenarioId) return;
    setError(null);
    setBusy(true);
    try {
      await api.createIntervention(selectedScenarioId, {
        name: 'Combined Survival Bundle (Advance + Defer + Cut)',
        parameters: { intervention_type: 'combined_bundle' },
        bundle_actions: [
          {
            intervention_type: 'request_customer_advance',
            percentage: '25',
            advance_offset_days: 3,
          },
          {
            intervention_type: 'delay_supplier_payment',
            days_shifted: 20,
          },
          {
            intervention_type: 'reduce_discretionary_expenses',
            percentage: '15',
          },
        ],
      });
      setAiRecommendation(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate bundle.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulateQueueBundle() {
    if (!selectedScenarioId || bundleQueue.length < 2) return;
    setError(null);
    setBusy(true);
    try {
      await api.createIntervention(selectedScenarioId, {
        name: customName.trim() || `Custom Bundle (${bundleQueue.length} actions)`,
        parameters: { intervention_type: 'combined_bundle' },
        bundle_actions: bundleQueue,
      });
      setBundleQueue([]);
      setCustomName('');
      setAiRecommendation(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate custom bundle.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddIntervention(e: FormEvent) {
    e.preventDefault();
    if (!selectedScenarioId) return;
    setError(null);
    setBusy(true);
    try {
      await api.createIntervention(selectedScenarioId, {
        name: customName.trim() || undefined,
        parameters: buildCurrentParams(),
      });
      setCustomName('');
      setAiRecommendation(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate intervention.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteIntervention(id: number) {
    if (!selectedScenarioId) return;
    setError(null);
    try {
      await api.deleteIntervention(id);
      setAiRecommendation(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove intervention.');
    }
  }

  async function handleAICompare() {
    if (!selectedScenarioId) return;
    setError(null);
    setAiBusy(true);
    try {
      const rec = await api.compareInterventionsWithAI(selectedScenarioId, consentToAi);
      setAiRecommendation(rec);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI comparison failed.');
    } finally {
      setAiBusy(false);
    }
  }

  const chartData = comparison
    ? comparison.baseline_results.projection.map((pt, idx) => {
        const row: Record<string, string | number> = {
          label: formatShortDate(pt.period_label),
          rawLabel: pt.period_label,
          Baseline: Number(pt.ending_cash),
          Stressed: Number(
            comparison.stressed_results.projection[idx]?.ending_cash ?? pt.ending_cash,
          ),
        };
        comparison.interventions.forEach((intItem) => {
          row[`int_${intItem.id}`] = Number(
            intItem.calculated_results.projection_metrics.projection[idx]?.ending_cash ?? 0,
          );
        });
        return row;
      })
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14243A]">Intervention Comparator</h1>
          <p className="text-sm text-[#5C6B7A]">
            Test corrective actions against a stressed scenario and weigh financial gains vs.
            trade-offs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-[#5C6B7A]">Scenario:</label>
          <select
            value={selectedScenarioId ?? ''}
            onChange={(e) => {
              setSelectedScenarioId(Number(e.target.value));
              setAiRecommendation(null);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.scenario_name} ({s.horizon_days}d)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#EEF4F8] text-[#2463A6] text-xs font-medium hover:bg-slate-200 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Export Brief
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <form
        onSubmit={handleAddIntervention}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
            <PlusCircle className="h-4 w-4 text-[#148A83]" />
            <h2>Simulate an Intervention</h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyPreset('delay_supplier_payment', 'Delay supplier +20 days', { days: 20 })
              }
              className="text-xs px-2.5 py-1 rounded-full bg-[#EEF4F8] text-[#2463A6] hover:bg-slate-200 cursor-pointer"
            >
              + Delay supplier 20d
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyPreset('request_customer_advance', '30% customer advance', { pct: '30' })
              }
              className="text-xs px-2.5 py-1 rounded-full bg-[#EEF4F8] text-[#2463A6] hover:bg-slate-200 cursor-pointer"
            >
              + 30% customer advance
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyPreset('reduce_discretionary_expenses', 'Cut discretionary 15%', {
                  pct: '15',
                })
              }
              className="text-xs px-2.5 py-1 rounded-full bg-[#EEF4F8] text-[#2463A6] hover:bg-slate-200 cursor-pointer"
            >
              + Cut discretionary 15%
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void applySurvivalBundlePreset()}
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-[#14243A] text-white hover:bg-[#1e3454] cursor-pointer"
            >
              <Layers className="h-3 w-3" />
              + Survival Bundle
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
              Intervention Type
            </label>
            <select
              value={interventionType}
              onChange={(e) => setInterventionType(e.target.value as InterventionType)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {catalog.map((item) => (
                <option key={item.intervention_type} value={item.intervention_type}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
              Label (Optional)
            </label>
            <input
              type="text"
              placeholder={activeCatalogItem?.label ?? 'e.g. Move supplier payment +20 days'}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {activeCatalogItem?.supports_days_shifted && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Days Shifted</label>
              <input
                type="number"
                min="1"
                value={daysShifted}
                onChange={(e) => setDaysShifted(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {activeCatalogItem?.supports_percentage && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Percentage (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="100"
                value={percentage}
                onChange={(e) => setPercentage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {activeCatalogItem?.supports_fixed_amount && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Amount ({business.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={fixedAmount}
                onChange={(e) => setFixedAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {(interventionType === 'request_customer_advance' ||
            interventionType === 'accelerate_invoice_collection' ||
            interventionType === 'explore_short_term_financing') && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Cash Arrival (Days from today)
              </label>
              <input
                type="number"
                min="1"
                value={advanceOffsetDays}
                onChange={(e) => setAdvanceOffsetDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {interventionType === 'explore_short_term_financing' && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Estimated Fee (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={financingCostPct}
                onChange={(e) => setFinancingCostPct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {activeCatalogItem?.supports_target_counterparty && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Target Counterparty (Optional)
              </label>
              <input
                type="text"
                placeholder="All matching if blank"
                value={targetCounterparty}
                onChange={(e) => setTargetCounterparty(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {activeCatalogItem?.supports_target_category && (
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Target Category (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. marketing, equipment"
                value={targetCategory}
                onChange={(e) => setTargetCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}
        </div>

        {bundleQueue.length > 0 && (
          <div className="rounded-lg bg-[#EEF4F8] border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#14243A]">Bundle Queue:</span>
              {bundleQueue.map((item, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[#14243A]"
                >
                  {item.intervention_type.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBundleQueue([])}
                className="text-[#5C6B7A] hover:underline cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={busy || bundleQueue.length < 2}
                onClick={() => void handleSimulateQueueBundle()}
                className="px-3 py-1.5 rounded-lg bg-[#14243A] text-white font-medium disabled:opacity-50 cursor-pointer"
              >
                Simulate Bundle ({bundleQueue.length})
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy || bundleQueue.length >= 5}
            onClick={() => setBundleQueue((prev) => [...prev, buildCurrentParams()])}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-[#14243A] text-xs font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            + Add to Bundle
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Calculating...' : 'Add Intervention'}
          </button>
        </div>
      </form>

      {comparison && (
        <>
          {comparison.numerically_strongest_note && (
            <div className="rounded-xl bg-[#EEF4F8] border border-[#2463A6]/30 p-4 flex items-start gap-3 text-sm">
              <Award className="h-5 w-5 text-[#2463A6] shrink-0 mt-0.5" />
              <div className="text-[#14243A]">{comparison.numerically_strongest_note}</div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
            <h2 className="text-base font-semibold text-[#14243A]">
              Cash-Flow Trajectory Comparison ({comparison.currency})
            </h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val), comparison.currency)}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.rawLabel ?? ''}
                  />
                  <Legend />
                  <ReferenceLine y={0} stroke="#DC2626" strokeDasharray="4 4" />
                  <Line
                    type="monotone"
                    dataKey="Baseline"
                    stroke="#148A83"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="Stressed"
                    stroke="#DC2626"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                  {comparison.interventions.map((item, idx) => (
                    <Line
                      key={item.id}
                      type="monotone"
                      dataKey={`int_${item.id}`}
                      name={item.name}
                      stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-[#14243A]">
                Scenario &amp; Intervention Matrix
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#EEF4F8] text-xs uppercase text-[#5C6B7A]">
                  <tr>
                    <th className="px-4 py-3">Option</th>
                    <th className="px-4 py-3 text-right">Ending Cash</th>
                    <th className="px-4 py-3 text-right">Lowest Cash</th>
                    <th className="px-4 py-3">Shortfall</th>
                    <th className="px-4 py-3 text-right">Gain vs Stressed</th>
                    <th className="px-4 py-3">Trade-offs</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="px-4 py-3 font-semibold text-[#148A83]">Baseline Scenario</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">
                      {formatMoney(comparison.baseline_results.ending_cash, comparison.currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatMoney(comparison.baseline_results.lowest_cash, comparison.currency)}
                    </td>
                    <td className="px-4 py-3">
                      {comparison.baseline_results.first_shortfall_date
                        ? formatShortDate(comparison.baseline_results.first_shortfall_date)
                        : 'None'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#5C6B7A]">—</td>
                    <td className="px-4 py-3 text-xs text-[#5C6B7A]">Unstressed baseline</td>
                    <td className="px-4 py-3" />
                  </tr>

                  <tr className="bg-rose-50/40">
                    <td className="px-4 py-3 font-semibold text-rose-700">Stressed Scenario</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-rose-700">
                      {formatMoney(comparison.stressed_results.ending_cash, comparison.currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-rose-700">
                      {formatMoney(comparison.stressed_results.lowest_cash, comparison.currency)}
                    </td>
                    <td className="px-4 py-3 text-rose-700">
                      {comparison.stressed_results.first_shortfall_date
                        ? formatShortDate(comparison.stressed_results.first_shortfall_date)
                        : 'None'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#5C6B7A]">—</td>
                    <td className="px-4 py-3 text-xs text-[#5C6B7A]">Unmitigated event</td>
                    <td className="px-4 py-3" />
                  </tr>

                  {comparison.interventions.map((item) => {
                    const isBest = comparison.numerically_strongest_intervention_id === item.id;
                    const pm = item.calculated_results.projection_metrics;
                    const imp = item.calculated_results.impact;
                    return (
                      <tr key={item.id} className={isBest ? 'bg-[#EEF4F8]/50' : ''}>
                        <td className="px-4 py-3 font-semibold text-[#14243A]">
                          {item.name}
                          {isBest && (
                            <span className="ml-2 text-[10px] px-2 py-0.5 rounded bg-[#2463A6] text-white uppercase">
                              Strongest
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold">
                          {formatMoney(pm.ending_cash, comparison.currency)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatMoney(pm.lowest_cash, comparison.currency)}
                        </td>
                        <td className="px-4 py-3">
                          {pm.first_shortfall_date ? formatShortDate(pm.first_shortfall_date) : 'None'}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold text-[#148A83]">
                          {formatSignedMoney(
                            imp.cash_improvement_vs_stressed,
                            comparison.currency,
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#5C6B7A] max-w-xs">
                          {item.trade_offs.join(' ')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteIntervention(item.id)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label={`Delete ${item.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {(() => {
            const best = comparison.interventions.find(
              (i) => i.id === comparison.numerically_strongest_intervention_id,
            );
            const steps = best?.calculated_results.action_timeline ?? [];
            if (!best || steps.length === 0) return null;
            return (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 shadow-2xs">
                <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
                  <CalendarCheck className="h-4 w-4 text-[#148A83]" />
                  <h2>Action Plan for {best.name}</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-3.5 space-y-1"
                    >
                      <div className="text-[11px] font-semibold uppercase text-[#2463A6]">
                        Target: {formatShortDate(step.target_date)}
                      </div>
                      <p className="text-xs font-semibold text-[#14243A]">{step.action}</p>
                      <p className="text-[11px] text-[#148A83] font-medium">
                        {step.expected_effect}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#14243A]">
                  AI Recommendation &amp; Trade-off Analysis
                </h2>
                <p className="text-xs text-[#5C6B7A]">
                  {aiStatus?.available
                    ? 'Compare numerical outcomes and trade-offs across your tested options.'
                    : 'AI comparison commentary is currently unavailable.'}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-[#5C6B7A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentToAi}
                    onChange={(e) => setConsentToAi(e.target.checked)}
                  />
                  Send metrics to AI
                </label>
                <button
                  type="button"
                  disabled={
                    aiBusy ||
                    comparison.interventions.length === 0 ||
                    !consentToAi ||
                    aiStatus?.available === false
                  }
                  onClick={() => void handleAICompare()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#14243A] text-white text-xs font-medium hover:bg-[#1e3454] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {aiBusy ? 'Analyzing...' : 'Compare with AI'}
                </button>
              </div>
            </div>

            {aiRecommendation && (
              <div className="rounded-lg bg-[#F7F9FB] border border-slate-200 p-4 space-y-3 text-sm">
                <p className="font-semibold text-[#14243A]">
                  Strongest under current assumptions: {aiRecommendation.strongest_option_name}
                </p>
                <p className="text-[#14243A]">{aiRecommendation.numerical_rationale}</p>
                <div>
                  <p className="text-xs font-semibold uppercase text-[#5C6B7A] mb-1">
                    Trade-offs to weigh
                  </p>
                  <ul className="list-disc pl-4 text-xs text-[#5C6B7A] space-y-1">
                    {aiRecommendation.trade_off_analysis.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                </div>
                <p className="text-[11px] text-[#5C6B7A] italic">{aiRecommendation.disclaimer}</p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
