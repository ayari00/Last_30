export type BusinessType =
  | 'startup'
  | 'sme'
  | 'agriculture'
  | 'cooperative'
  | 'freelance'
  | 'other';

export interface Business {
  id: number;
  name: string;
  business_type: BusinessType;
  industry: string;
  currency: string;
  opening_cash_balance: string;
  opening_balance_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessCreatePayload {
  name: string;
  business_type: BusinessType;
  industry?: string;
  currency: string;
  opening_cash_balance: string;
  opening_balance_date?: string | null;
  notes?: string | null;
}

export type TransactionType = 'income' | 'expense';
export type PaymentStatus = 'paid' | 'pending' | 'overdue';
export type TransactionSource =
  | 'manual'
  | 'csv_import'
  | 'excel_import'
  | 'document_ocr'
  | 'user_estimate';

export interface Transaction {
  id: number;
  business_id: number;
  transaction_date: string;
  due_date: string | null;
  description: string;
  amount: string;
  currency: string;
  original_amount?: string | null;
  original_currency?: string | null;
  exchange_rate?: string | null;
  exchange_rate_date?: string | null;
  transaction_type: TransactionType;
  category: string;
  counterparty: string | null;
  payment_status: PaymentStatus;
  source: TransactionSource;
  is_estimate: boolean;
  created_at: string;
}

export interface TransactionCreatePayload {
  transaction_date: string;
  due_date?: string | null;
  description: string;
  amount: string;
  currency: string;
  exchange_rate?: string | null;
  exchange_rate_date?: string | null;
  transaction_type: TransactionType;
  category: string;
  counterparty?: string | null;
  payment_status: PaymentStatus;
  source?: TransactionSource;
  is_estimate?: boolean;
}

export type ObligationType = 'payable' | 'receivable';

export interface FinancialObligation {
  id: number;
  business_id: number;
  description: string;
  amount: string;
  currency: string;
  due_date: string;
  obligation_type: ObligationType;
  status: PaymentStatus;
  category: string;
  counterparty: string | null;
  is_estimate: boolean;
  created_at: string;
}

export interface ObligationCreatePayload {
  description: string;
  amount: string;
  currency: string;
  due_date: string;
  obligation_type: ObligationType;
  status: PaymentStatus;
  category: string;
  counterparty?: string | null;
  is_estimate?: boolean;
}

export interface ColumnMapping {
  transaction_date: string | null;
  due_date: string | null;
  description: string | null;
  amount: string | null;
  credit: string | null;
  debit: string | null;
  currency: string | null;
  transaction_type: string | null;
  category: string | null;
  counterparty: string | null;
  payment_status: string | null;
}

export interface ParsedImportRow {
  row_number: number;
  status: 'valid' | 'duplicate' | 'invalid';
  errors: string[];
  is_duplicate: boolean;
  raw_data: Record<string, unknown>;
  transaction_date: string | null;
  due_date: string | null;
  description: string | null;
  amount: string | null;
  currency: string | null;
  transaction_type: TransactionType | null;
  category: string;
  counterparty: string | null;
  payment_status: PaymentStatus;
  is_estimate: boolean;
}

export interface ImportPreviewResponse {
  filename: string;
  file_type: 'csv' | 'xlsx';
  detected_columns: string[];
  suggested_mapping: ColumnMapping;
  total_rows: number;
  valid_count: number;
  duplicate_count: number;
  invalid_count: number;
  rows: ParsedImportRow[];
}

export interface ConfirmedImportRow {
  transaction_date: string;
  due_date?: string | null;
  description: string;
  amount: string;
  currency: string;
  transaction_type: TransactionType;
  category: string;
  counterparty?: string | null;
  payment_status: PaymentStatus;
  is_estimate: boolean;
}

export interface ImportConfirmResponse {
  accepted_count: number;
  skipped_duplicate_count: number;
  rejected_count: number;
  rejected_reasons: string[];
  created_ids: number[];
}

export interface DataCoverage {
  actual_transactions_count: number;
  estimate_transactions_count: number;
  pending_obligations_count: number;
  earliest_transaction_date: string | null;
  latest_transaction_date: string | null;
  last_updated_at: string | null;
  has_sufficient_history_for_runway: boolean;
  has_sufficient_history_for_anomalies: boolean;
}

export interface FinancialSummary {
  business_id: number;
  business_name: string;
  currency: string;
  as_of_date: string;
  opening_cash_balance: string;
  realized_income: string;
  realized_expenses: string;
  net_realized_cash_flow: string;
  current_cash_balance: string;
  estimated_future_income: string;
  estimated_future_expenses: string;
  upcoming_obligations_30d: string;
  upcoming_obligations_90d: string;
  outstanding_receivables: string;
  outstanding_payables: string;
  overdue_receivables: string;
  overdue_payables: string;
  estimated_runway_days: number | null;
  runway_status: string;
  runway_formula_note: string;
  data_coverage: DataCoverage;
}

export interface MonthlyCashFlowPoint {
  month: string;
  actual_income: string;
  actual_expenses: string;
  estimated_income: string;
  estimated_expenses: string;
  net_cash_flow: string;
  data_kind: 'actual' | 'mixed' | 'estimate';
}

export interface ProjectedCashPoint {
  period_label: string;
  date: string;
  starting_cash: string;
  expected_inflows: string;
  expected_outflows: string;
  net_change: string;
  ending_cash: string;
  confidence_low?: string | null;
  confidence_high?: string | null;
  inflow_sources: Record<string, string>;
  outflow_sources: Record<string, string>;
}

export interface ForecastModelComparison {
  model_name: string;
  display_name: string;
  mae: string;
  rmse: string;
  sample_count: number;
  selected: boolean;
}

export interface ForecastEvaluation {
  evaluated: boolean;
  method: string;
  selected_model?: string;
  selected_model_label?: string;
  baseline_mae: string | null;
  moving_avg_mae: string | null;
  model_comparisons?: ForecastModelComparison[];
  note: string;
}

export interface RadarIntelligence {
  business_id: number;
  currency: string;
  as_of_date: string;
  selected_model: string;
  selected_model_label: string;
  executive_summary: string;
  forecast_reliability: string;
  timing_and_seasonality_notes: string[];
  data_gaps: string[];
  model_comparisons: ForecastModelComparison[];
  suggested_scenarios: SuggestedWhatIf[];
}

export interface ForecastAccuracyItem {
  snapshot_id: number;
  snapshot_date: string;
  target_end_date: string;
  horizon_days: number;
  model_name: string;
  projected_ending_cash: string;
  actual_ending_cash: string;
  absolute_error: string;
}

export interface ForecastAccuracy {
  business_id: number;
  currency: string;
  matured_count: number;
  pending_count: number;
  realized_mae: string | null;
  snapshots: ForecastAccuracyItem[];
}

export interface CashFlowResponse {
  business_id: number;
  currency: string;
  as_of_date: string;
  horizon_days: number;
  step: 'daily' | 'weekly';
  current_cash_balance: string;
  projected_ending_cash: string;
  lowest_projected_cash: string;
  lowest_cash_date: string | null;
  first_shortfall_date: string | null;
  assumptions: string[];
  monthly_trends: MonthlyCashFlowPoint[];
  projection: ProjectedCashPoint[];
  forecast_evaluation: ForecastEvaluation;
}

export interface RiskAlert {
  id: string;
  title: string;
  severity: 'high' | 'medium' | 'low';
  category: string;
  evidence: string;
  affected_period: string;
  explanation: string;
  suggested_next_step: string;
}

export interface AnomalyItem {
  transaction_id: number;
  transaction_date: string;
  description: string;
  transaction_type: string;
  amount: string;
  baseline_median: string;
  deviation_note: string;
}

export interface RisksResponse {
  business_id: number;
  currency: string;
  as_of_date: string;
  horizon_days: number;
  alerts: RiskAlert[];
  anomalies: AnomalyItem[];
  anomaly_detection_active: boolean;
  anomaly_method_note: string;
}

export type EventType =
  | 'payment_delay'
  | 'revenue_decrease'
  | 'expense_increase'
  | 'unexpected_expense'
  | 'supplier_price_increase'
  | 'production_decrease'
  | 'harvest_delay'
  | 'custom_event';

export interface ScenarioParameters {
  event_type: EventType;
  target_counterparty?: string | null;
  target_category?: string | null;
  direction?: 'inflow' | 'outflow' | null;
  delay_days?: number | null;
  percentage_change?: string | null;
  amount_change?: string | null;
  start_offset_days?: number;
  duration_days?: number | null;
  affected_period?: string;
}

export interface AIInterpretedEvent extends ScenarioParameters {
  confidence: 'high' | 'medium' | 'low';
  needs_clarification: boolean;
  missing_information: string[];
  clarification_questions: string[];
}

export interface EventInterpretResponse {
  interpreted: AIInterpretedEvent;
  ready_to_simulate: boolean;
  available_customers: string[];
  available_suppliers: string[];
  available_categories: string[];
}

export interface ScenarioProjectionMetrics {
  starting_cash: string;
  ending_cash: string;
  lowest_cash: string;
  lowest_cash_date: string | null;
  first_shortfall_date: string | null;
  total_expected_inflows: string;
  total_expected_outflows: string;
  projection: ProjectedCashPoint[];
}

export interface ScenarioComparisonDelta {
  ending_cash_delta: string;
  lowest_cash_delta: string;
  inflows_delta: string;
  outflows_delta: string;
  shortfall_amount: string;
  additional_shortfall_days: number;
}

export interface ScenarioSensitivityBand {
  trials: number;
  p10_ending_cash: string;
  p50_ending_cash: string;
  p90_ending_cash: string;
  p10_lowest_cash: string;
  note: string;
}

export interface AIExplanation {
  summary: string;
  affected_variables: string[];
  pressure_timing: string;
  why_it_matters: string;
  assumptions_used: string[];
  missing_information: string[];
  risk_severity?: 'critical' | 'high' | 'moderate' | 'low';
  graph_insight?: string;
  cascading_effects?: string[];
  mitigation_actions?: string[];
}

export interface AIScenarioTrajectoryPoint {
  period_label: string;
  baseline_cash: string;
  stressed_cash: string;
  low_cash: string;
  high_cash: string;
}

export interface DirectAISimulateResponse {
  status: 'simulated' | 'needs_clarification';
  interpreted: AIInterpretedEvent;
  scenario: Scenario | null;
  ai_graph_points: AIScenarioTrajectoryPoint[];
}

export interface Scenario {
  id: number;
  business_id: number;
  event_id: number;
  scenario_name: string;
  horizon_days: number;
  step: string;
  event_type: EventType;
  event_description: string;
  parameters: ScenarioParameters;
  assumptions: string[];
  baseline_results: ScenarioProjectionMetrics;
  scenario_results: ScenarioProjectionMetrics;
  comparison: ScenarioComparisonDelta;
  sensitivity?: ScenarioSensitivityBand | null;
  ai_explanation: AIExplanation | null;
  created_at: string;
}

export interface AIStatus {
  available: boolean;
  provider: string;
  model: string;
  reason: string;
  privacy_notice: string;
}

export type InterventionType =
  | 'delay_supplier_payment'
  | 'request_customer_advance'
  | 'reduce_discretionary_expenses'
  | 'postpone_planned_purchase'
  | 'accelerate_invoice_collection'
  | 'adjust_operational_spending'
  | 'explore_short_term_financing'
  | 'combined_bundle';

export interface InterventionCatalogItem {
  intervention_type: InterventionType;
  label: string;
  description: string;
  default_trade_offs: string[];
  supports_days_shifted: boolean;
  supports_percentage: boolean;
  supports_fixed_amount: boolean;
  supports_target_counterparty: boolean;
  supports_target_category: boolean;
}

export interface InterventionParameters {
  intervention_type: InterventionType;
  days_shifted?: number | null;
  percentage?: string | null;
  fixed_amount?: string | null;
  advance_offset_days?: number;
  target_counterparty?: string | null;
  target_category?: string | null;
  financing_cost_pct?: string | null;
}

export interface InterventionImpactMetrics {
  cash_improvement_vs_stressed: string;
  lowest_cash_improvement_vs_stressed: string;
  shortfall_reduction: string;
  additional_cash_availability: string;
  obligations_deferred_or_reduced: string;
}

export interface InterventionActionStep {
  target_date: string;
  action: string;
  expected_effect: string;
}

export interface InterventionItem {
  id: number;
  business_id: number;
  scenario_id: number;
  name: string;
  intervention_type: InterventionType;
  parameters: InterventionParameters;
  calculated_results: {
    projection_metrics: ScenarioProjectionMetrics;
    impact: InterventionImpactMetrics;
    assumptions: string[];
    action_timeline?: InterventionActionStep[];
    bundle_actions?: InterventionParameters[];
  };
  trade_offs: string[];
  created_at: string;
}

export interface InterventionListResponse {
  scenario_id: number;
  scenario_name: string;
  currency: string;
  baseline_results: ScenarioProjectionMetrics;
  stressed_results: ScenarioProjectionMetrics;
  interventions: InterventionItem[];
  numerically_strongest_intervention_id: number | null;
  numerically_strongest_note: string | null;
}

export interface AIInterventionRecommendation {
  strongest_option_name: string;
  numerical_rationale: string;
  trade_off_analysis: string[];
  missing_information: string[];
  additional_suggested_actions: string[];
  disclaimer: string;
  graph_insight?: string;
  survival_verdict?: string;
  recommended_execution_steps?: string[];
}

export interface AIOptimizeResponse {
  comparison: InterventionListResponse;
  recommendation: AIInterventionRecommendation;
}

export interface ExtractedInvoiceData {
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  counterparty: string | null;
  total_amount: string | null;
  currency: string | null;
  payment_status: PaymentStatus | null;
  transaction_type: TransactionType | null;
  description: string | null;
  category: string;
  extraction_method: string;
  extraction_warnings: string[];
}

export interface ImportedDocument {
  id: number;
  business_id: number;
  filename: string;
  document_type: string;
  extraction_status: string;
  extracted_data: ExtractedInvoiceData;
  created_at: string;
}

export interface DocumentConfirmPayload {
  save_as: 'transaction' | 'obligation';
  transaction_date: string;
  due_date?: string | null;
  description: string;
  amount: string;
  currency: string;
  transaction_type: TransactionType;
  category: string;
  counterparty?: string | null;
  payment_status: PaymentStatus;
}

export interface DocumentConfirmResponse {
  document_id: number;
  extraction_status: string;
  saved_as: 'transaction' | 'obligation';
  created_record_id: number;
}

export interface SuggestedWhatIf {
  title: string;
  prompt: string;
  rationale: string;
}

export interface AIRadarBrief {
  executive_summary: string;
  key_vulnerabilities: string[];
  data_gaps: string[];
  suggested_scenarios: SuggestedWhatIf[];
  disclaimer: string;
}

export interface AIForecastReview {
  trajectory_assessment: string;
  forecast_reliability: string;
  seasonality_and_timing_notes: string[];
  suggested_forecast_refinements: string[];
  disclaimer: string;
}

export interface AIScenarioSuggestionsResponse {
  suggestions: SuggestedWhatIf[];
}

export interface AIChartPoint {
  period_label: string;
  projected_cash: string;
  low_cash: string;
  high_cash: string;
}

export interface AIRiskWarning {
  id: string;
  title: string;
  severity: 'high' | 'medium' | 'low';
  category: string;
  evidence: string;
  explanation: string;
  affected_period: string;
  recommended_action: 'interventions' | 'decision-lab' | 'financial-data';
  action_label: string;
}

export interface AIRadarDashboardResponse {
  executive_summary: string;
  cash_flow_graph_points: AIChartPoint[];
  cash_flow_graph_insight: string;
  monthly_trend_graph_insight: string;
  risk_alerts_summary: string;
  risk_alerts: AIRiskWarning[];
  key_vulnerabilities: string[];
  data_gaps: string[];
  suggested_scenarios: SuggestedWhatIf[];
  disclaimer: string;
}

export interface ResetWorkspaceResponse {
  reset: boolean;
  scope: 'workspace' | 'business';
  deleted_businesses: number;
  deleted_transactions: number;
  deleted_obligations: number;
  deleted_events: number;
  deleted_scenarios: number;
  deleted_interventions: number;
  deleted_documents: number;
  deleted_forecast_snapshots: number;
}

export type AssistantLanguage = 'en' | 'fr' | 'ar' | 'tn';
export type AssistantMood = 'calm' | 'analytical' | 'caution' | 'critical';

export interface AIAssistantExplainResponse {
  language: AssistantLanguage;
  headline: string;
  spoken_script: string;
  key_highlights: string[];
  mood: AssistantMood;
  suggested_followups: string[];
}

export interface AssistantSettings {
  enabled: boolean;
  language: AssistantLanguage;
  autoSpeak: boolean;
}
