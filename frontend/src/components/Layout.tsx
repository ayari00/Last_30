import {
  Activity,
  AlertTriangle,
  Database,
  FlaskConical,
  GitCompare,
  Menu,
  Plus,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { AssistantSettings, Business } from '../types/api';

export type PageKey = 'dashboard' | 'decision-lab' | 'interventions' | 'financial-data' | 'settings';

interface LayoutProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  selectedBusiness: Business | null;
  backendHealthy: boolean | null;
  assistantSettings: AssistantSettings;
  onToggleAssistant: () => void;
  children: ReactNode;
}

const NAV_ITEMS: { key: PageKey; label: string; subtitle: string; icon: typeof Activity }[] = [
  {
    key: 'dashboard',
    label: 'Resilience Radar',
    subtitle: 'Cash position, projections, and early risk indicators',
    icon: Activity,
  },
  {
    key: 'decision-lab',
    label: 'What-if Decision Lab',
    subtitle: 'Simulate unexpected events and test cash impact',
    icon: FlaskConical,
  },
  {
    key: 'interventions',
    label: 'Intervention Comparator',
    subtitle: 'Compare corrective actions and trade-offs side-by-side',
    icon: GitCompare,
  },
  {
    key: 'financial-data',
    label: 'Financial Data',
    subtitle: 'Ledgers, CSV/Excel imports, obligations, and invoices',
    icon: Database,
  },
  {
    key: 'settings',
    label: 'Business Settings',
    subtitle: 'Profile, base currency, and opening cash balance',
    icon: Settings,
  },
];

export function Layout({
  activePage,
  onNavigate,
  selectedBusiness,
  backendHealthy,
  assistantSettings,
  onToggleAssistant,
  children,
}: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const currentMeta = NAV_ITEMS.find((item) => item.key === activePage) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-[#F7F9FB] text-[#14243A]">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#14243A] text-white flex flex-col shrink-0 transition-transform lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#148A83] flex items-center justify-center shadow-sm">
              <ShieldAlert className="h-5 w-5 text-white" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight">AHEAD</span>
              <p className="text-[11px] text-slate-300 leading-tight">NOVIX Decision Intel</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white cursor-pointer"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = activePage === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  onNavigate(key);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors text-left cursor-pointer ${
                  active
                    ? 'bg-[#2463A6] text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-5 py-4 border-t border-white/10 text-[11px] text-slate-400 space-y-2">
          <p className="text-slate-300 font-medium leading-snug">
            Know your risk. Simulate your options. Act before it&apos;s too late.
          </p>
          <p className="leading-snug">
            Decision-support software only. Not licensed financial advice.
          </p>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {backendHealthy === false && (
          <div className="bg-rose-600 text-white px-6 py-2 text-xs font-medium flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Backend API is unreachable. Start the FastAPI server on port 8000 to load and save
            financial data.
          </div>
        )}

        <header className="min-h-16 bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-[#14243A] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h2 className="text-sm font-semibold text-[#14243A] leading-tight">
                {currentMeta.label}
              </h2>
              <p className="text-xs text-[#5C6B7A] hidden sm:block">{currentMeta.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {selectedBusiness && (
              <button
                type="button"
                onClick={onToggleAssistant}
                title="Activate or deactivate 3D AI Voice Assistant"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  assistantSettings.enabled
                    ? 'bg-[#EEF4F8] border-[#2463A6]/40 text-[#2463A6]'
                    : 'bg-white border-slate-200 text-[#5C6B7A] hover:text-[#14243A]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  3D Avatar: {assistantSettings.enabled ? 'ON' : 'OFF'}
                </span>
              </button>
            )}
            {!selectedBusiness && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-xs font-medium bg-[#EEF4F8] text-[#2463A6] px-3 py-1.5 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Create Business Profile
              </button>
            )}

            {selectedBusiness && activePage !== 'financial-data' && (
              <button
                type="button"
                onClick={() => onNavigate('financial-data')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#148A83] text-white text-xs font-medium hover:bg-[#0f706a] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Add Data</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
