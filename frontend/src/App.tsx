import { useCallback, useEffect, useState } from 'react';
import { Layout, type PageKey } from './components/Layout';
import { BusinessSettingsPage } from './pages/BusinessSettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { DecisionLabPage } from './pages/DecisionLabPage';
import { FinancialDataPage } from './pages/FinancialDataPage';
import { InterventionsPage } from './pages/InterventionsPage';
import { api } from './services/api';
import type { Business, Transaction } from './types/api';

export function App() {
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<number | null>(null);
  const [draftPrompt, setDraftPrompt] = useState<string>('');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const refreshBusinesses = useCallback(async (preferredId?: number) => {
    try {
      await api.health();
      setBackendHealthy(true);
      const list = await api.listBusinesses();
      setBusinesses(list);
      if (preferredId && list.some((b) => b.id === preferredId)) {
        setSelectedBusinessId(preferredId);
      } else if (list.length > 0) {
        setSelectedBusinessId((prev) =>
          prev && list.some((b) => b.id === prev) ? prev : list[0].id,
        );
      } else {
        setSelectedBusinessId(null);
      }
    } catch {
      setBackendHealthy(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshTransactions = useCallback(async (businessId: number | null) => {
    if (!businessId) {
      setTransactions([]);
      return;
    }
    try {
      const txs = await api.listTransactions(businessId);
      setTransactions(txs);
    } catch {
      setTransactions([]);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        await api.health();
        const list = await api.listBusinesses();
        if (!active) return;
        setBackendHealthy(true);
        setBusinesses(list);
        if (list.length > 0) {
          setSelectedBusinessId(list[0].id);
        }
      } catch {
        if (active) setBackendHealthy(false);
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadTxs() {
      if (!selectedBusinessId) {
        if (active) setTransactions([]);
        return;
      }
      try {
        const txs = await api.listTransactions(selectedBusinessId);
        if (active) setTransactions(txs);
      } catch {
        if (active) setTransactions([]);
      }
    }
    void loadTxs();
    return () => {
      active = false;
    };
  }, [selectedBusinessId]);

  const selectedBusiness = businesses.find((b) => b.id === selectedBusinessId) ?? null;

  return (
    <Layout
      activePage={activePage}
      onNavigate={setActivePage}
      businesses={businesses}
      selectedBusiness={selectedBusiness}
      onSelectBusiness={setSelectedBusinessId}
      backendHealthy={backendHealthy}
    >
      {loading ? (
        <div className="text-sm text-[#5C6B7A]">Loading workspace...</div>
      ) : (
        <>
          {activePage === 'dashboard' && (
            <DashboardPage
              business={selectedBusiness}
              transactions={transactions}
              onNavigate={setActivePage}
              onTestWhatIfPrompt={(promptText) => {
                setDraftPrompt(promptText);
                setActivePage('decision-lab');
              }}
            />
          )}
          {activePage === 'decision-lab' && (
            <DecisionLabPage
              business={selectedBusiness}
              initialPrompt={draftPrompt}
              onSelectScenarioForInterventions={(scenarioId) => {
                setSelectedScenarioId(scenarioId);
                setActivePage('interventions');
              }}
            />
          )}
          {activePage === 'interventions' && (
            <InterventionsPage
              business={selectedBusiness}
              initialScenarioId={selectedScenarioId}
            />
          )}
          {activePage === 'financial-data' && (
            <FinancialDataPage
              business={selectedBusiness}
              transactions={transactions}
              onRefresh={() => refreshTransactions(selectedBusinessId)}
            />
          )}
          {activePage === 'settings' && (
            <BusinessSettingsPage
              key={selectedBusiness?.id ?? 'new'}
              business={selectedBusiness}
              businesses={businesses}
              onSelectBusiness={(id) => {
                setResetNotice(null);
                setSelectedBusinessId(id);
              }}
              onNavigate={setActivePage}
              initialNotice={resetNotice}
              onSaved={async (saved) => {
                setResetNotice(null);
                await refreshBusinesses(saved.id);
              }}
              onResetBusinessData={async () => {
                setSelectedScenarioId(null);
                setDraftPrompt('');
                await refreshTransactions(selectedBusinessId);
                setResetNotice(
                  'All financial records, scenarios, interventions, and documents for this business have been cleared.',
                );
              }}
              onResetAllWorkspace={async () => {
                setBusinesses([]);
                setSelectedBusinessId(null);
                setSelectedScenarioId(null);
                setDraftPrompt('');
                setTransactions([]);
                setResetNotice(
                  'Everything has been reset. Create a new business profile to start fresh.',
                );
                await refreshBusinesses();
              }}
            />
          )}
        </>
      )}
    </Layout>
  );
}

export default App;
