import type {
  AIAssistantExplainResponse,
  AIExplanation,
  AIForecastReview,
  AIInterventionRecommendation,
  AIOptimizeResponse,
  AIRadarBrief,
  AIRadarDashboardResponse,
  AIScenarioSuggestionsResponse,
  AIStatus,
  AssistantLanguage,
  Business,
  BusinessCreatePayload,
  CashFlowResponse,
  ColumnMapping,
  ConfirmedImportRow,
  DirectAISimulateResponse,
  DocumentConfirmPayload,
  DocumentConfirmResponse,
  EventInterpretResponse,
  FinancialObligation,
  FinancialSummary,
  ForecastAccuracy,
  ImportConfirmResponse,
  ImportedDocument,
  ImportPreviewResponse,
  InterventionCatalogItem,
  InterventionItem,
  InterventionListResponse,
  InterventionParameters,
  ObligationCreatePayload,
  RadarIntelligence,
  ResetWorkspaceResponse,
  RisksResponse,
  Scenario,
  ScenarioParameters,
  Transaction,
  TransactionCreatePayload,
  TransactionSource,
} from '../types/api';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const isFormData = options?.body instanceof FormData;
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errData = (await response.json()) as { detail?: unknown };
      if (errData?.detail) {
        message =
          typeof errData.detail === 'string' ? errData.detail : JSON.stringify(errData.detail);
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      sp.set(key, String(val));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const api = {
  health: () => request<{ status: string; app: string }>('/api/health'),
  listBusinesses: () => request<Business[]>('/api/businesses'),
  createBusiness: (payload: BusinessCreatePayload) =>
    request<Business>('/api/businesses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBusiness: (id: number, payload: Partial<BusinessCreatePayload>) =>
    request<Business>(`/api/businesses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  resetBusinessData: (id: number) =>
    request<ResetWorkspaceResponse>(`/api/businesses/${id}/reset`, {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    }),
  resetAllWorkspace: () =>
    request<ResetWorkspaceResponse>('/api/businesses/reset-all', {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    }),

  listTransactions: (businessId: number) =>
    request<Transaction[]>(`/api/businesses/${businessId}/transactions`),
  createTransaction: (businessId: number, payload: TransactionCreatePayload) =>
    request<Transaction>(`/api/businesses/${businessId}/transactions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTransaction: (transactionId: number, payload: Partial<TransactionCreatePayload>) =>
    request<Transaction>(`/api/transactions/${transactionId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTransaction: (transactionId: number) =>
    request<void>(`/api/transactions/${transactionId}`, {
      method: 'DELETE',
    }),

  previewImport: (businessId: number, file: File, mapping?: ColumnMapping) => {
    const formData = new FormData();
    formData.append('file', file);
    if (mapping) {
      formData.append('mapping_json', JSON.stringify(mapping));
    }
    return request<ImportPreviewResponse>(
      `/api/businesses/${businessId}/transactions/import/preview`,
      { method: 'POST', body: formData },
    );
  },
  confirmImport: (
    businessId: number,
    rows: ConfirmedImportRow[],
    source: TransactionSource,
    skipDuplicates = true,
  ) =>
    request<ImportConfirmResponse>(`/api/businesses/${businessId}/transactions/import`, {
      method: 'POST',
      body: JSON.stringify({ rows, source, skip_duplicates: skipDuplicates }),
    }),

  listObligations: (businessId: number) =>
    request<FinancialObligation[]>(`/api/businesses/${businessId}/obligations`),
  createObligation: (businessId: number, payload: ObligationCreatePayload) =>
    request<FinancialObligation>(`/api/businesses/${businessId}/obligations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateObligation: (obligationId: number, payload: Partial<ObligationCreatePayload>) =>
    request<FinancialObligation>(`/api/obligations/${obligationId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteObligation: (obligationId: number) =>
    request<void>(`/api/obligations/${obligationId}`, {
      method: 'DELETE',
    }),

  getFinancialSummary: (
    businessId: number,
    opts?: { startDate?: string; endDate?: string; asOfDate?: string },
  ) =>
    request<FinancialSummary>(
      `/api/businesses/${businessId}/financial-summary${buildQuery({
        start_date: opts?.startDate,
        end_date: opts?.endDate,
        as_of_date: opts?.asOfDate,
      })}`,
    ),
  getCashFlow: (
    businessId: number,
    opts?: {
      horizonDays?: number;
      step?: 'daily' | 'weekly';
      startDate?: string;
      endDate?: string;
      asOfDate?: string;
    },
  ) =>
    request<CashFlowResponse>(
      `/api/businesses/${businessId}/cash-flow${buildQuery({
        horizon_days: opts?.horizonDays,
        step: opts?.step,
        start_date: opts?.startDate,
        end_date: opts?.endDate,
        as_of_date: opts?.asOfDate,
      })}`,
    ),
  getRisks: (businessId: number, opts?: { horizonDays?: number; asOfDate?: string }) =>
    request<RisksResponse>(
      `/api/businesses/${businessId}/risks${buildQuery({
        horizon_days: opts?.horizonDays,
        as_of_date: opts?.asOfDate,
      })}`,
    ),

  getRadarIntelligence: (
    businessId: number,
    opts?: { horizonDays?: number; step?: 'daily' | 'weekly'; asOfDate?: string },
  ) =>
    request<RadarIntelligence>(
      `/api/businesses/${businessId}/radar-intelligence${buildQuery({
        horizon_days: opts?.horizonDays,
        step: opts?.step,
        as_of_date: opts?.asOfDate,
      })}`,
    ),

  getForecastAccuracy: (businessId: number, asOfDate?: string) =>
    request<ForecastAccuracy>(
      `/api/businesses/${businessId}/forecast-accuracy${buildQuery({ as_of_date: asOfDate })}`,
    ),

  getAIStatus: () => request<AIStatus>('/api/ai/status'),
  interpretEvent: (businessId: number, prompt: string, consentToSendToAi: boolean) =>
    request<EventInterpretResponse>(`/api/businesses/${businessId}/events/interpret`, {
      method: 'POST',
      body: JSON.stringify({ prompt, consent_to_send_to_ai: consentToSendToAi }),
    }),
  createScenario: (
    businessId: number,
    payload: {
      scenario_name: string;
      description: string;
      parameters: ScenarioParameters;
      horizon_days: number;
      step: 'daily' | 'weekly';
    },
  ) =>
    request<Scenario>(`/api/businesses/${businessId}/scenarios`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  directAISimulate: (
    businessId: number,
    payload: { prompt: string; horizonDays: number; step: 'daily' | 'weekly' },
  ) =>
    request<DirectAISimulateResponse>(`/api/businesses/${businessId}/scenarios/ai-simulate`, {
      method: 'POST',
      body: JSON.stringify({
        prompt: payload.prompt,
        horizon_days: payload.horizonDays,
        step: payload.step,
      }),
    }),
  listScenarios: (businessId: number) =>
    request<Scenario[]>(`/api/businesses/${businessId}/scenarios`),
  explainScenario: (scenarioId: number, consentToSendToAi: boolean) =>
    request<AIExplanation>('/api/ai/explain', {
      method: 'POST',
      body: JSON.stringify({ scenario_id: scenarioId, consent_to_send_to_ai: consentToSendToAi }),
    }),

  getInterventionCatalog: () =>
    request<InterventionCatalogItem[]>('/api/interventions/catalog'),
  listInterventions: (scenarioId: number) =>
    request<InterventionListResponse>(`/api/scenarios/${scenarioId}/interventions`),
  createIntervention: (
    scenarioId: number,
    payload: {
      name?: string;
      parameters: InterventionParameters;
      bundle_actions?: InterventionParameters[];
    },
  ) =>
    request<InterventionItem>(`/api/scenarios/${scenarioId}/interventions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteIntervention: (interventionId: number) =>
    request<void>(`/api/interventions/${interventionId}`, {
      method: 'DELETE',
    }),
  compareInterventionsWithAI: (scenarioId: number, consentToSendToAi: boolean) =>
    request<AIInterventionRecommendation>(
      `/api/scenarios/${scenarioId}/interventions/compare-ai`,
      {
        method: 'POST',
        body: JSON.stringify({ consent_to_send_to_ai: consentToSendToAi }),
      },
    ),
  aiOptimizeInterventions: (scenarioId: number, replaceExisting = false) =>
    request<AIOptimizeResponse>(`/api/scenarios/${scenarioId}/interventions/ai-optimize`, {
      method: 'POST',
      body: JSON.stringify({ replace_existing: replaceExisting }),
    }),

  listDocuments: (businessId: number) =>
    request<ImportedDocument[]>(`/api/businesses/${businessId}/documents`),
  uploadDocument: (
    businessId: number,
    file: File,
    documentType: string,
    consentToSendToAi: boolean,
  ) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('document_type', documentType);
    formData.append('consent_to_send_to_ai', String(consentToSendToAi));
    return request<ImportedDocument>(`/api/businesses/${businessId}/documents`, {
      method: 'POST',
      body: formData,
    });
  },
  confirmDocument: (documentId: number, payload: DocumentConfirmPayload) =>
    request<DocumentConfirmResponse>(`/api/documents/${documentId}/confirm`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRadarAIBrief: (
    businessId: number,
    opts: { consentToSendToAi: boolean; horizonDays: number; step: 'daily' | 'weekly' },
  ) =>
    request<AIRadarBrief>(`/api/businesses/${businessId}/radar/ai-brief`, {
      method: 'POST',
      body: JSON.stringify({
        consent_to_send_to_ai: opts.consentToSendToAi,
        horizon_days: opts.horizonDays,
        step: opts.step,
      }),
    }),

  getRadarAIDashboard: (
    businessId: number,
    opts: { consentToSendToAi: boolean; horizonDays: number; step: 'daily' | 'weekly' },
  ) =>
    request<AIRadarDashboardResponse>(`/api/businesses/${businessId}/radar/ai-dashboard`, {
      method: 'POST',
      body: JSON.stringify({
        consent_to_send_to_ai: opts.consentToSendToAi,
        horizon_days: opts.horizonDays,
        step: opts.step,
      }),
    }),

  getForecastAIReview: (
    businessId: number,
    opts: { consentToSendToAi: boolean; horizonDays: number; step: 'daily' | 'weekly' },
  ) =>
    request<AIForecastReview>(`/api/businesses/${businessId}/forecast/ai-review`, {
      method: 'POST',
      body: JSON.stringify({
        consent_to_send_to_ai: opts.consentToSendToAi,
        horizon_days: opts.horizonDays,
        step: opts.step,
      }),
    }),

  getScenarioAISuggestions: (businessId: number, consentToSendToAi: boolean) =>
    request<AIScenarioSuggestionsResponse>(
      `/api/businesses/${businessId}/scenarios/ai-suggestions`,
      {
        method: 'POST',
        body: JSON.stringify({ consent_to_send_to_ai: consentToSendToAi }),
      },
    ),

  explainWithAssistant: (
    businessId: number,
    payload: {
      page: 'dashboard' | 'decision-lab' | 'interventions' | 'financial-data' | 'settings';
      language: AssistantLanguage;
      horizonDays?: number;
      step?: 'daily' | 'weekly';
      scenarioId?: number | null;
      question?: string;
    },
  ) =>
    request<AIAssistantExplainResponse>(`/api/businesses/${businessId}/assistant/explain`, {
      method: 'POST',
      body: JSON.stringify({
        page: payload.page,
        language: payload.language,
        horizon_days: payload.horizonDays ?? 30,
        step: payload.step ?? 'daily',
        scenario_id: payload.scenarioId ?? null,
        question: payload.question ?? null,
      }),
    }),
};
