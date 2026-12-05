import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Coins,
  Plus,
  Rocket,
  RotateCcw,
  Sparkles,
  Sprout,
  Store,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import type { PageKey } from '../components/Layout';
import { api } from '../services/api';
import type { AssistantLanguage, AssistantSettings, Business, BusinessType } from '../types/api';
import { formatMoney } from '../utils/format';

interface BusinessSettingsPageProps {
  business: Business | null;
  businesses: Business[];
  onSelectBusiness: (id: number) => void;
  onNavigate: (page: PageKey) => void;
  initialNotice?: string | null;
  onSaved: (saved: Business) => Promise<void>;
  onResetBusinessData: () => Promise<void>;
  onResetAllWorkspace: () => Promise<void>;
  assistantSettings: AssistantSettings;
  onUpdateAssistantSettings: (next: AssistantSettings) => void;
}

const BUSINESS_TYPES: {
  value: BusinessType;
  label: string;
  hint: string;
  icon: typeof Building2;
}[] = [
  {
    value: 'startup',
    label: 'Startup',
    hint: 'Runway & burn tracking',
    icon: Rocket,
  },
  {
    value: 'sme',
    label: 'SME / Small Business',
    hint: 'Receivables, suppliers & margin',
    icon: Store,
  },
  {
    value: 'agriculture',
    label: 'Agricultural Business',
    hint: 'Seasonal harvest & input cycles',
    icon: Sprout,
  },
  {
    value: 'cooperative',
    label: 'Agricultural Cooperative',
    hint: 'Shared batches & member payouts',
    icon: Users,
  },
  {
    value: 'freelance',
    label: 'Independent',
    hint: 'Client invoices & cash buffer',
    icon: Briefcase,
  },
  {
    value: 'other',
    label: 'Other',
    hint: 'General commercial activity',
    icon: Building2,
  },
];

const COMMON_CURRENCIES = [
  { code: 'TND', label: 'TND — Tunisian Dinar' },
  { code: 'EUR', label: 'EUR — Euro' },
  { code: 'USD', label: 'USD — US Dollar' },
  { code: 'GBP', label: 'GBP — British Pound' },
  { code: 'MAD', label: 'MAD — Moroccan Dirham' },
  { code: 'DZD', label: 'DZD — Algerian Dinar' },
];

export function BusinessSettingsPage({
  business,
  businesses,
  onSelectBusiness,
  onNavigate,
  initialNotice = null,
  onSaved,
  onResetBusinessData,
  onResetAllWorkspace,
  assistantSettings,
  onUpdateAssistantSettings,
}: BusinessSettingsPageProps) {
  const [mode, setMode] = useState<'edit' | 'create'>(business ? 'edit' : 'create');
  const [name, setName] = useState(business?.name ?? '');
  const [businessType, setBusinessType] = useState<BusinessType>(business?.business_type ?? 'sme');

  const initialCurrency = business?.currency ?? 'TND';
  const isCommonCurrency = COMMON_CURRENCIES.some((c) => c.code === initialCurrency);
  const [currencyChoice, setCurrencyChoice] = useState(
    isCommonCurrency ? initialCurrency : 'CUSTOM',
  );
  const [customCurrency, setCustomCurrency] = useState(isCommonCurrency ? '' : initialCurrency);

  const [openingCashBalance, setOpeningCashBalance] = useState(
    business?.opening_cash_balance ?? '0.00',
  );
  const [openingBalanceDate, setOpeningBalanceDate] = useState(
    business?.opening_balance_date ?? '',
  );
  const [notes, setNotes] = useState(business?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [confirmResetScope, setConfirmResetScope] = useState<'business' | 'workspace' | null>(null);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState<string | null>(initialNotice);
  const [error, setError] = useState<string | null>(null);

  const effectiveCurrency = (
    currencyChoice === 'CUSTOM' ? customCurrency : currencyChoice
  ).toUpperCase();

  function switchMode(nextMode: 'edit' | 'create') {
    setMode(nextMode);
    setMessage(null);
    setError(null);
    if (nextMode === 'edit' && business) {
      setName(business.name);
      setBusinessType(business.business_type);
      const common = COMMON_CURRENCIES.some((c) => c.code === business.currency);
      setCurrencyChoice(common ? business.currency : 'CUSTOM');
      setCustomCurrency(common ? '' : business.currency);
      setOpeningCashBalance(business.opening_cash_balance);
      setOpeningBalanceDate(business.opening_balance_date ?? '');
      setNotes(business.notes ?? '');
    } else {
      setName('');
      setBusinessType('sme');
      setCurrencyChoice('TND');
      setCustomCurrency('');
      setOpeningCashBalance('0.00');
      setOpeningBalanceDate('');
      setNotes('');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        business_type: businessType,
        currency: effectiveCurrency || 'TND',
        opening_cash_balance: openingCashBalance || '0.00',
        opening_balance_date: openingBalanceDate || null,
        notes: notes.trim() || null,
      };
      const saved =
        mode === 'edit' && business
          ? await api.updateBusiness(business.id, payload)
          : await api.createBusiness(payload);
      await onSaved(saved);
      setMode('edit');
      setMessage(
        mode === 'edit'
          ? 'Business profile saved.'
          : `Business profile "${saved.name}" created.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save business profile.');
    } finally {
      setSaving(false);
    }
  }

  const activeTypeMeta =
    BUSINESS_TYPES.find((t) => t.value === (business?.business_type ?? 'sme')) ?? BUSINESS_TYPES[1];
  const ActiveTypeIcon = activeTypeMeta.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14243A]">Business Profile</h1>
          <p className="text-sm text-[#5C6B7A]">
            Manage your business identity, base currency, and starting cash position.
          </p>
        </div>

        {business && (
          <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium shadow-2xs">
            <button
              type="button"
              onClick={() => switchMode('edit')}
              className={`px-3.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                mode === 'edit'
                  ? 'bg-[#14243A] text-white'
                  : 'text-[#5C6B7A] hover:text-[#14243A]'
              }`}
            >
              Edit Profile
            </button>
            <button
              type="button"
              onClick={() => switchMode('create')}
              className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                mode === 'create'
                  ? 'bg-[#148A83] text-white'
                  : 'text-[#5C6B7A] hover:text-[#14243A]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              New Business
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 space-y-6 shadow-2xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-[#EEF4F8] text-[#2463A6] flex items-center justify-center">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#14243A]">
                  {mode === 'edit' && business
                    ? `Editing: ${business.name}`
                    : 'Create New Business Profile'}
                </h2>
                <p className="text-xs text-[#5C6B7A]">
                  All cash-flow calculations and projections use this profile&apos;s base currency.
                </p>
              </div>
            </div>
          </div>

          {message && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {message}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('financial-data')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-900 hover:underline cursor-pointer"
              >
                Import or Enter Data
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C6B7A]">
              Business Type
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {BUSINESS_TYPES.map((t) => {
                const Icon = t.icon;
                const selected = businessType === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setBusinessType(t.value)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-[#2463A6] bg-[#EEF4F8] ring-1 ring-[#2463A6]'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          selected ? 'text-[#2463A6]' : 'text-[#5C6B7A]'
                        }`}
                      />
                      <span className="text-xs font-semibold text-[#14243A]">{t.label}</span>
                    </div>
                    <p className="text-[11px] text-[#5C6B7A] mt-1 leading-snug">{t.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
              Business Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Atlas Olive Cooperative"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2463A6]"
            />
          </div>

          <div className="rounded-xl bg-[#F7F9FB] border border-slate-200 p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#5C6B7A]">
              <Coins className="h-4 w-4 text-[#148A83]" />
              <span>Financial Baseline</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Base Currency
                </label>
                <select
                  value={currencyChoice}
                  onChange={(e) => setCurrencyChoice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {COMMON_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                  <option value="CUSTOM">Other ISO code...</option>
                </select>
                {currencyChoice === 'CUSTOM' && (
                  <input
                    type="text"
                    required
                    maxLength={10}
                    placeholder="e.g. CHF"
                    value={customCurrency}
                    onChange={(e) => setCustomCurrency(e.target.value.toUpperCase())}
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm uppercase"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Opening Cash Balance ({effectiveCurrency || 'TND'})
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={openingCashBalance}
                  onChange={(e) => setOpeningCashBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Opening Balance Date
                </label>
                <input
                  type="date"
                  value={openingBalanceDate}
                  onChange={(e) => setOpeningBalanceDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
              Operational Notes (Optional)
            </label>
            <textarea
              rows={3}
              placeholder="Seasonal harvest schedule, key customer payment terms, or recurring supplier notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2463A6]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            {mode === 'create' && business && (
              <button
                type="button"
                onClick={() => switchMode('edit')}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-[#5C6B7A] hover:text-[#14243A] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#2463A6] text-white text-sm font-medium hover:bg-[#1b4e84] disabled:opacity-50 cursor-pointer"
            >
              {saving
                ? 'Saving...'
                : mode === 'edit' && business
                  ? 'Save Changes'
                  : 'Create Business Profile'}
            </button>
          </div>
        </form>

        <div className="space-y-4">
          {business && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
              <div className="bg-[#14243A] text-white p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15 text-slate-100">
                    <ActiveTypeIcon className="h-3.5 w-3.5 text-[#148A83]" />
                    {activeTypeMeta.label}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#148A83] text-white">
                    {business.currency}
                  </span>
                </div>
                <div>
                  <h3 className="text-lg font-bold leading-snug">{business.name}</h3>
                </div>
              </div>

              <div className="p-5 space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#5C6B7A]">Opening Cash</span>
                  <span className="font-bold tabular-nums text-[#14243A]">
                    {formatMoney(business.opening_cash_balance, business.currency)}
                  </span>
                </div>
                {business.opening_balance_date && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#5C6B7A]">Balance Date</span>
                    <span className="text-xs font-medium text-[#14243A] inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-[#5C6B7A]" />
                      {business.opening_balance_date}
                    </span>
                  </div>
                )}
                {business.notes && (
                  <p className="text-xs text-[#5C6B7A] bg-[#F7F9FB] border border-slate-200 rounded-lg p-3 leading-relaxed">
                    {business.notes}
                  </p>
                )}

                <div className="pt-2 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="w-full inline-flex items-center justify-between px-3.5 py-2 rounded-lg bg-[#EEF4F8] text-xs font-semibold text-[#2463A6] hover:bg-slate-200 cursor-pointer"
                  >
                    Open Resilience Radar
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('financial-data')}
                    className="w-full inline-flex items-center justify-between px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#14243A] hover:bg-slate-50 cursor-pointer"
                  >
                    Manage Transactions &amp; Imports
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {businesses.length > 1 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C6B7A]">
                  Your Businesses ({businesses.length})
                </h3>
              </div>
              <div className="space-y-1.5">
                {businesses.map((b) => {
                  const isActive = business?.id === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        onSelectBusiness(b.id);
                        setMode('edit');
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#EEF4F8] border-[#2463A6] font-semibold text-[#14243A]'
                          : 'bg-white border-slate-200 text-[#5C6B7A] hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{b.name}</span>
                      <span className="shrink-0 text-[11px] font-medium px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[#14243A]">
                        {b.currency}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#2463A6]">
                  3D AI Voice Assistant
                </h3>
                <p className="text-xs text-[#5C6B7A] mt-0.5">
                  Activate the multilingual 3D advisor on Resilience Radar &amp; What-if Decision Lab.
                </p>
              </div>
              <Sparkles className="h-4 w-4 text-[#148A83] shrink-0" />
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F7F9FB] px-3 py-2.5 text-xs cursor-pointer">
              <span className="font-semibold text-[#14243A]">Activate 3D Voice Avatar</span>
              <input
                type="checkbox"
                checked={assistantSettings.enabled}
                onChange={(e) =>
                  onUpdateAssistantSettings({ ...assistantSettings, enabled: e.target.checked })
                }
                className="h-4 w-4 accent-[#148A83]"
              />
            </label>

            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Voice Language
              </label>
              <select
                value={assistantSettings.language}
                onChange={(e) =>
                  onUpdateAssistantSettings({
                    ...assistantSettings,
                    language: e.target.value as AssistantLanguage,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#14243A]"
              >
                <option value="en">English</option>
                <option value="fr">Français (French)</option>
                <option value="ar">العربية (Arabic)</option>
                <option value="tn">تونسي (Tunisian Derja)</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-xs cursor-pointer">
              <span className="inline-flex items-center gap-1.5 text-[#5C6B7A]">
                <Volume2 className="h-3.5 w-3.5 text-[#2463A6]" />
                Auto-narrate new simulations
              </span>
              <input
                type="checkbox"
                checked={assistantSettings.autoSpeak}
                onChange={(e) =>
                  onUpdateAssistantSettings({ ...assistantSettings, autoSpeak: e.target.checked })
                }
                className="h-4 w-4 accent-[#2463A6]"
              />
            </label>
          </div>

          <div className="bg-white border border-rose-200 rounded-xl p-5 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-700">
                  Reset &amp; Data Cleanup
                </h3>
                <p className="text-xs text-[#5C6B7A] mt-0.5">
                  Clear financial records or wipe the entire workspace back to a clean slate.
                </p>
              </div>
              <RotateCcw className="h-4 w-4 text-rose-600 shrink-0" />
            </div>

            {confirmResetScope === null ? (
              <div className="flex flex-col gap-2">
                {business && (
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => {
                      setError(null);
                      setConfirmResetScope('business');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Current Business Data
                  </button>
                )}
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => {
                    setError(null);
                    setConfirmResetScope('workspace');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-rose-300 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Reset Everything
                </button>
              </div>
            ) : (
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3.5 space-y-3">
                <p className="text-xs text-rose-800 leading-relaxed">
                  {confirmResetScope === 'workspace'
                    ? 'This will permanently delete all business profiles, transactions, obligations, scenarios, interventions, documents, and forecast snapshots.'
                    : `This will permanently clear all transactions, obligations, scenarios, interventions, documents, and forecast snapshots for ${business?.name ?? 'this business'}, while keeping its profile.`}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={async () => {
                      setResetting(true);
                      setError(null);
                      setMessage(null);
                      try {
                        if (confirmResetScope === 'workspace') {
                          await api.resetAllWorkspace();
                          setConfirmResetScope(null);
                          await onResetAllWorkspace();
                          setMessage(
                            'Everything has been reset. Create a new business profile to start fresh.',
                          );
                        } else if (business) {
                          await api.resetBusinessData(business.id);
                          setConfirmResetScope(null);
                          await onResetBusinessData();
                          setMessage(
                            'All financial records, scenarios, interventions, and documents for this business have been cleared.',
                          );
                        }
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Failed to reset data.');
                      } finally {
                        setResetting(false);
                      }
                    }}
                    className="flex-1 px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                  >
                    {resetting
                      ? 'Resetting...'
                      : confirmResetScope === 'workspace'
                        ? 'Confirm Reset Everything'
                        : 'Confirm Clear Data'}
                  </button>
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => setConfirmResetScope(null)}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#5C6B7A] hover:text-[#14243A] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
