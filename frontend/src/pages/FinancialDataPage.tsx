import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FileText,
  PlusCircle,
  Sprout,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../services/api';
import { formatMoney } from '../utils/format';
import type {
  Business,
  ColumnMapping,
  ConfirmedImportRow,
  FinancialObligation,
  ImportConfirmResponse,
  ImportedDocument,
  ImportPreviewResponse,
  ObligationType,
  PaymentStatus,
  Transaction,
  TransactionType,
} from '../types/api';

interface FinancialDataPageProps {
  business: Business | null;
  transactions: Transaction[];
  onRefresh: () => Promise<void>;
}

type DataTab = 'transactions' | 'import' | 'documents' | 'obligations' | 'agriculture';

const MAPPING_FIELDS: { key: keyof ColumnMapping; label: string }[] = [
  { key: 'transaction_date', label: 'Transaction Date' },
  { key: 'description', label: 'Description' },
  { key: 'amount', label: 'Amount' },
  { key: 'transaction_type', label: 'Type (Income/Expense)' },
  { key: 'credit', label: 'Credit (Optional)' },
  { key: 'debit', label: 'Debit (Optional)' },
  { key: 'currency', label: 'Currency' },
  { key: 'category', label: 'Category' },
  { key: 'counterparty', label: 'Counterparty' },
  { key: 'payment_status', label: 'Payment Status' },
  { key: 'due_date', label: 'Due Date' },
];

export function FinancialDataPage({ business, transactions, onRefresh }: FinancialDataPageProps) {
  const [activeTab, setActiveTab] = useState<DataTab>('transactions');
  const [obligations, setObligations] = useState<FinancialObligation[]>([]);
  const [documents, setDocuments] = useState<ImportedDocument[]>([]);

  // Document OCR state
  const [docType, setDocType] = useState('invoice');
  const [docConsentAi, setDocConsentAi] = useState(true);
  const [reviewDoc, setReviewDoc] = useState<ImportedDocument | null>(null);
  const [docSaveAs, setDocSaveAs] = useState<'transaction' | 'obligation'>('transaction');
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [docDueDate, setDocDueDate] = useState('');
  const [docDesc, setDocDesc] = useState('');
  const [docAmount, setDocAmount] = useState('');
  const [docTxType, setDocTxType] = useState<TransactionType>('expense');
  const [docCategory, setDocCategory] = useState('operations');
  const [docParty, setDocParty] = useState('');
  const [docStatus, setDocStatus] = useState<PaymentStatus>('pending');

  // Manual transaction form
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [transactionType, setTransactionType] = useState<TransactionType>('income');
  const [txCurrency, setTxCurrency] = useState('');
  const [txExchangeRate, setTxExchangeRate] = useState('');
  const [txRateDate, setTxRateDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('sales');
  const [counterparty, setCounterparty] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [isEstimate, setIsEstimate] = useState(false);

  // Inline transaction edit
  const [editingTxId, setEditingTxId] = useState<number | null>(null);
  const [editTxDesc, setEditTxDesc] = useState('');
  const [editTxAmount, setEditTxAmount] = useState('');
  const [editTxStatus, setEditTxStatus] = useState<PaymentStatus>('paid');

  // Import state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [excludedRows, setExcludedRows] = useState<Record<number, boolean>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importResult, setImportResult] = useState<ImportConfirmResponse | null>(null);

  // Obligation form
  const [obDesc, setObDesc] = useState('');
  const [obAmount, setObAmount] = useState('');
  const [obDueDate, setObDueDate] = useState(() =>
    new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  );
  const [obType, setObType] = useState<ObligationType>('payable');
  const [obCategory, setObCategory] = useState('supplier');
  const [obParty, setObParty] = useState('');

  // Agricultural seasonal planner form
  const [cropName, setCropName] = useState('Seasonal Harvest');
  const [harvestDate, setHarvestDate] = useState(() =>
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  );
  const [buyerPaymentDate, setBuyerPaymentDate] = useState(() =>
    new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10),
  );
  const [expectedRevenue, setExpectedRevenue] = useState('');
  const [productionCosts, setProductionCosts] = useState('');
  const [inputCostDate, setInputCostDate] = useState(() =>
    new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
  );
  const [expectedYieldNote, setExpectedYieldNote] = useState('');
  const [buyerName, setBuyerName] = useState('');

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    const bizId = business?.id;
    async function loadSideData() {
      if (!bizId) {
        if (active) {
          setObligations([]);
          setDocuments([]);
        }
        return;
      }
      try {
        const [obs, docs] = await Promise.all([
          api.listObligations(bizId),
          api.listDocuments(bizId),
        ]);
        if (!active) return;
        setObligations(obs);
        setDocuments(docs);
      } catch {
        if (!active) return;
        setObligations([]);
        setDocuments([]);
      }
    }
    void loadSideData();
    return () => {
      active = false;
    };
  }, [business?.id, refreshTick]);

  async function refreshSideData() {
    setRefreshTick((t) => t + 1);
  }

  if (!business) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-[#5C6B7A]">
        Please create or select a business profile in Business Settings first.
      </div>
    );
  }

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    if (!business) return;
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const effectiveCcy = (txCurrency.trim() || business.currency).toUpperCase();
      const needsFx = effectiveCcy !== business.currency;
      await api.createTransaction(business.id, {
        transaction_date: transactionDate,
        due_date: dueDate || null,
        description: description.trim(),
        amount,
        currency: effectiveCcy,
        exchange_rate: needsFx ? txExchangeRate || null : null,
        exchange_rate_date: needsFx ? txRateDate || null : null,
        transaction_type: transactionType,
        category: category.trim() || 'uncategorized',
        counterparty: counterparty.trim() || null,
        payment_status: paymentStatus,
        source: isEstimate ? 'user_estimate' : 'manual',
        is_estimate: isEstimate,
      });
      setDescription('');
      setAmount('');
      setCounterparty('');
      setDueDate('');
      setTxCurrency('');
      setTxExchangeRate('');
      setStatusMessage('Transaction saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTxEdit(txId: number) {
    setError(null);
    setBusy(true);
    try {
      await api.updateTransaction(txId, {
        description: editTxDesc.trim(),
        amount: editTxAmount,
        payment_status: editTxStatus,
      });
      setEditingTxId(null);
      setStatusMessage('Transaction updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update transaction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTx(id: number) {
    setError(null);
    try {
      await api.deleteTransaction(id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete transaction.');
    }
  }

  async function runImportPreview(file: File, customMapping?: ColumnMapping) {
    if (!business) return;
    setError(null);
    setImportResult(null);
    setBusy(true);
    try {
      const result = await api.previewImport(business.id, file, customMapping);
      setPreview(result);
      setMapping(result.suggested_mapping);
      setExcludedRows({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse file.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmImport() {
    if (!business || !preview) return;
    setError(null);
    setBusy(true);
    try {
      const rowsToImport: ConfirmedImportRow[] = preview.rows
        .filter((r) => {
          if (excludedRows[r.row_number]) return false;
          if (r.status === 'invalid') return false;
          if (r.status === 'duplicate' && skipDuplicates) return false;
          return (
            r.transaction_date !== null &&
            r.description !== null &&
            r.amount !== null &&
            r.currency !== null &&
            r.transaction_type !== null
          );
        })
        .map((r) => ({
          transaction_date: r.transaction_date!,
          due_date: r.due_date,
          description: r.description!,
          amount: r.amount!,
          currency: r.currency!,
          transaction_type: r.transaction_type!,
          category: r.category,
          counterparty: r.counterparty,
          payment_status: r.payment_status,
          is_estimate: r.is_estimate,
        }));

      const summary = await api.confirmImport(
        business.id,
        rowsToImport,
        preview.file_type === 'xlsx' ? 'excel_import' : 'csv_import',
        skipDuplicates,
      );
      setImportResult(summary);
      setPreview(null);
      setSelectedFile(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save imported rows.');
    } finally {
      setBusy(false);
    }
  }

  async function handleObligationSubmit(e: FormEvent) {
    e.preventDefault();
    if (!business) return;
    setError(null);
    setBusy(true);
    try {
      await api.createObligation(business.id, {
        description: obDesc.trim(),
        amount: obAmount,
        currency: business.currency,
        due_date: obDueDate,
        obligation_type: obType,
        status: 'pending',
        category: obCategory.trim() || 'operations',
        counterparty: obParty.trim() || null,
        is_estimate: false,
      });
      setObDesc('');
      setObAmount('');
      setObParty('');
      setStatusMessage('Financial obligation added.');
      await refreshSideData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create obligation.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkObligationPaid(ob: FinancialObligation) {
    setError(null);
    try {
      await api.updateObligation(ob.id, { status: ob.status === 'paid' ? 'pending' : 'paid' });
      await refreshSideData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update obligation.');
    }
  }

  async function handleDeleteObligation(id: number) {
    setError(null);
    try {
      await api.deleteObligation(id);
      await refreshSideData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete obligation.');
    }
  }

  function selectDocForReview(doc: ImportedDocument) {
    setReviewDoc(doc);
    const ex = doc.extracted_data;
    setDocDate(ex.invoice_date ?? new Date().toISOString().slice(0, 10));
    setDocDueDate(ex.due_date ?? '');
    setDocDesc(ex.description ?? `Invoice ${ex.invoice_number ?? doc.filename}`);
    setDocAmount(ex.total_amount ?? '');
    setDocTxType(ex.transaction_type ?? 'expense');
    setDocCategory(ex.category || 'operations');
    setDocParty(ex.counterparty ?? '');
    setDocStatus(ex.payment_status ?? 'pending');
  }

  async function handleDocumentUpload(file: File) {
    if (!business) return;
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const uploaded = await api.uploadDocument(business.id, file, docType, docConsentAi);
      selectDocForReview(uploaded);
      await refreshSideData();
      setStatusMessage(
        `Extracted fields from "${uploaded.filename}" (${uploaded.extracted_data.extraction_method}). Review and confirm before saving.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document extraction failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDocument(e: FormEvent) {
    e.preventDefault();
    if (!business || !reviewDoc) return;
    setError(null);
    setBusy(true);
    try {
      const res = await api.confirmDocument(reviewDoc.id, {
        save_as: docSaveAs,
        transaction_date: docDate,
        due_date: docDueDate || null,
        description: docDesc.trim(),
        amount: docAmount,
        currency: business.currency,
        transaction_type: docTxType,
        category: docCategory.trim() || 'operations',
        counterparty: docParty.trim() || null,
        payment_status: docStatus,
      });
      setReviewDoc(null);
      setStatusMessage(`Document confirmed and saved as ${res.saved_as} (#${res.created_record_id}).`);
      await Promise.all([onRefresh(), refreshSideData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm document.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAgricultureSubmit(e: FormEvent) {
    e.preventDefault();
    if (!business) return;
    setError(null);
    setBusy(true);
    try {
      const yieldSuffix = expectedYieldNote.trim() ? ` (Yield est: ${expectedYieldNote.trim()})` : '';
      if (expectedRevenue && Number(expectedRevenue) > 0) {
        await api.createTransaction(business.id, {
          transaction_date: harvestDate,
          due_date: buyerPaymentDate,
          description: `${cropName.trim()} expected harvest revenue${yieldSuffix}`,
          amount: expectedRevenue,
          currency: business.currency,
          transaction_type: 'income',
          category: 'harvest_revenue',
          counterparty: buyerName.trim() || null,
          payment_status: 'pending',
          source: 'user_estimate',
          is_estimate: true,
        });
      }
      if (productionCosts && Number(productionCosts) > 0) {
        await api.createTransaction(business.id, {
          transaction_date: inputCostDate,
          due_date: inputCostDate,
          description: `${cropName.trim()} estimated production & input costs`,
          amount: productionCosts,
          currency: business.currency,
          transaction_type: 'expense',
          category: 'agricultural_inputs',
          counterparty: null,
          payment_status: 'pending',
          source: 'user_estimate',
          is_estimate: true,
        });
      }
      setExpectedRevenue('');
      setProductionCosts('');
      setExpectedYieldNote('');
      setStatusMessage('Seasonal agricultural estimates added to your cash-flow baseline.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save agricultural assumptions.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14243A]">Financial Data</h1>
          <p className="text-sm text-[#5C6B7A]">
            Import CSV/Excel ledgers, manage upcoming obligations, and enter seasonal estimates in{' '}
            <span className="font-semibold text-[#14243A]">{business.currency}</span>.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            { id: 'transactions', label: 'Transactions & Entry', icon: PlusCircle },
            { id: 'import', label: 'CSV / Excel Import', icon: FileSpreadsheet },
            { id: 'documents', label: `Invoices & OCR (${documents.length})`, icon: FileText },
            { id: 'obligations', label: `Obligations (${obligations.length})`, icon: CalendarClock },
            { id: 'agriculture', label: 'Seasonal / Agriculture', icon: Sprout },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
              activeTab === id
                ? 'bg-[#14243A] text-white'
                : 'bg-white border border-slate-200 text-[#5C6B7A] hover:text-[#14243A]'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {statusMessage && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {statusMessage}
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {activeTab === 'import' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
              <Upload className="h-4 w-4 text-[#2463A6]" />
              <h2>Upload CSV or Excel (.xlsx) Ledger</h2>
            </div>
            <p className="text-sm text-[#5C6B7A]">
              Upload a .csv or .xlsx file to preview, map columns, and resolve any formatting or
              duplicate issues before importing.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  if (file) {
                    void runImportPreview(file);
                  }
                }}
                className="text-sm text-[#5C6B7A] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-[#EEF4F8] file:text-[#2463A6] hover:file:bg-slate-200"
              />
            </div>

            {importResult && (
              <div className="rounded-lg bg-[#EEF4F8] border border-slate-200 p-4 text-sm space-y-1">
                <p className="font-semibold text-[#14243A]">Import Summary</p>
                <p className="text-[#5C6B7A]">
                  Accepted: <span className="font-semibold text-[#148A83]">{importResult.accepted_count}</span>{' '}
                  &middot; Skipped duplicates:{' '}
                  <span className="font-semibold">{importResult.skipped_duplicate_count}</span>{' '}
                  &middot; Rejected:{' '}
                  <span className="font-semibold text-rose-700">{importResult.rejected_count}</span>
                </p>
              </div>
            )}
          </div>

          {preview && mapping && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-[#14243A]">
                    Preview: {preview.filename} ({preview.total_rows} rows)
                  </h3>
                  <p className="text-xs text-[#5C6B7A]">
                    Valid: <span className="font-semibold text-[#148A83]">{preview.valid_count}</span>{' '}
                    &middot; Duplicates:{' '}
                    <span className="font-semibold text-amber-700">{preview.duplicate_count}</span>{' '}
                    &middot; Invalid:{' '}
                    <span className="font-semibold text-rose-700">{preview.invalid_count}</span>
                  </p>
                </div>

                {selectedFile && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runImportPreview(selectedFile, mapping)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-[#14243A] hover:bg-slate-50 cursor-pointer"
                  >
                    Re-apply Column Mapping
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#F7F9FB] p-4 rounded-lg border border-slate-200">
                {MAPPING_FIELDS.map(({ key, label }) => (
                  <div key={key}>
                    <label className="block text-[11px] font-medium text-[#5C6B7A] mb-1">
                      {label}
                    </label>
                    <select
                      value={mapping[key] ?? ''}
                      onChange={(e) =>
                        setMapping({
                          ...mapping,
                          [key]: e.target.value || null,
                        })
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="">(None)</option>
                      {preview.detected_columns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto max-h-96 border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#EEF4F8] text-[#5C6B7A] uppercase sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Include</th>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Description</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Validation Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.rows.map((row) => {
                      const canInclude = row.status !== 'invalid';
                      const included = canInclude && !excludedRows[row.row_number];
                      return (
                        <tr key={row.row_number} className="hover:bg-slate-50">
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              disabled={!canInclude}
                              checked={included}
                              onChange={(e) =>
                                setExcludedRows((prev) => ({
                                  ...prev,
                                  [row.row_number]: !e.target.checked,
                                }))
                              }
                            />
                          </td>
                          <td className="px-3 py-2 text-[#5C6B7A]">{row.row_number}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded font-medium capitalize ${
                                row.status === 'valid'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : row.status === 'duplicate'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="px-3 py-2">{row.transaction_date ?? '—'}</td>
                          <td className="px-3 py-2">{row.description ?? '—'}</td>
                          <td className="px-3 py-2 capitalize text-[#5C6B7A]">{row.category}</td>
                          <td className="px-3 py-2 capitalize">{row.transaction_type ?? '—'}</td>
                          <td className="px-3 py-2 text-right">
                            {row.amount ? `${row.amount} ${row.currency}` : '—'}
                          </td>
                          <td className="px-3 py-2 text-rose-700">
                            {row.errors.length > 0
                              ? row.errors.join(' ')
                              : row.is_duplicate
                                ? 'Matches existing transaction.'
                                : 'Ready'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-sm text-[#14243A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                  />
                  Skip duplicate rows automatically
                </label>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmImport()}
                  className="px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Importing...' : 'Confirm & Save Valid Rows'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'documents' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
              <FileText className="h-4 w-4 text-[#2463A6]" />
              <h2>Upload Invoice or Receipt (PDF, Image, Text)</h2>
            </div>
            <p className="text-sm text-[#5C6B7A]">
              Upload a PDF, image, or text invoice to extract fields for review before saving.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="invoice">Invoice</option>
                <option value="receipt">Receipt</option>
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-[#14243A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={docConsentAi}
                  onChange={(e) => setDocConsentAi(e.target.checked)}
                />
                Use smart document extraction
              </label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleDocumentUpload(f);
                }}
                className="text-sm text-[#5C6B7A] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-[#EEF4F8] file:text-[#2463A6] hover:file:bg-slate-200"
              />
            </div>
          </div>

          {reviewDoc && (
            <form
              onSubmit={handleConfirmDocument}
              className="bg-white border border-[#2463A6]/40 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-[#14243A]">
                  Review &amp; Confirm Extracted Fields: {reviewDoc.filename}
                </h3>
                <span className="text-xs px-2.5 py-0.5 rounded bg-[#EEF4F8] text-[#2463A6] font-medium">
                  {reviewDoc.extracted_data.extraction_method.startsWith('ai:')
                    ? 'Smart Extraction'
                    : reviewDoc.extracted_data.extraction_method === 'deterministic_text_parser'
                      ? 'Text Extraction'
                      : 'Manual Review'}
                </span>
              </div>

              {reviewDoc.extracted_data.extraction_warnings.length > 0 && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
                  {reviewDoc.extracted_data.extraction_warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Save As</label>
                  <select
                    value={docSaveAs}
                    onChange={(e) => setDocSaveAs(e.target.value as 'transaction' | 'obligation')}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="transaction">Ledger Transaction</option>
                    <option value="obligation">Upcoming Obligation</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                    Invoice Date
                  </label>
                  <input
                    type="date"
                    required
                    value={docDate}
                    onChange={(e) => setDocDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Due Date</label>
                  <input
                    type="date"
                    value={docDueDate}
                    onChange={(e) => setDocDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                    Description
                  </label>
                  <input
                    type="text"
                    required
                    value={docDesc}
                    onChange={(e) => setDocDesc(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                    Amount ({business.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={docAmount}
                    onChange={(e) => setDocAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Type</label>
                  <select
                    value={docTxType}
                    onChange={(e) => setDocTxType(e.target.value as TransactionType)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="expense">Expense (Supplier Bill)</option>
                    <option value="income">Income (Customer Invoice)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                    Counterparty
                  </label>
                  <input
                    type="text"
                    value={docParty}
                    onChange={(e) => setDocParty(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                    Payment Status
                  </label>
                  <select
                    value={docStatus}
                    onChange={(e) => setDocStatus(e.target.value as PaymentStatus)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="pending">Pending</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewDoc(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] cursor-pointer"
                >
                  Confirm &amp; Save
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-[#14243A]">Uploaded Documents</h3>
            </div>
            {documents.length === 0 ? (
              <div className="p-6 text-sm text-[#5C6B7A]">No documents uploaded yet.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#EEF4F8] text-xs uppercase text-[#5C6B7A]">
                  <tr>
                    <th className="px-4 py-3">Filename</th>
                    <th className="px-4 py-3">Counterparty</th>
                    <th className="px-4 py-3 text-right">Extracted Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {documents.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-medium">{d.filename}</td>
                      <td className="px-4 py-3 text-[#5C6B7A]">
                        {d.extracted_data.counterparty ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {d.extracted_data.total_amount
                          ? `${d.extracted_data.total_amount} ${d.extracted_data.currency ?? ''}`
                          : '—'}
                      </td>
                      <td className="px-4 py-3 capitalize">{d.extraction_status.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-3 text-right">
                        {d.extraction_status !== 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => selectDocForReview(d)}
                            className="text-xs px-3 py-1 rounded bg-[#2463A6] text-white cursor-pointer"
                          >
                            Review &amp; Confirm
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'obligations' && (
        <div className="space-y-6">
          <form
            onSubmit={handleObligationSubmit}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#14243A]">
              Add Upcoming Payable or Receivable Obligation
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Description</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Monthly rent, supplier invoice #402, or buyer contract"
                  value={obDesc}
                  onChange={(e) => setObDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Amount ({business.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={obAmount}
                  onChange={(e) => setObAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={obDueDate}
                  onChange={(e) => setObDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Type</label>
                <select
                  value={obType}
                  onChange={(e) => setObType(e.target.value as ObligationType)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="payable">Payable (Outflow)</option>
                  <option value="receivable">Receivable (Inflow)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Counterparty</label>
                <input
                  type="text"
                  placeholder="Supplier or customer"
                  value={obParty}
                  onChange={(e) => setObParty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Category</label>
                <input
                  type="text"
                  value={obCategory}
                  onChange={(e) => setObCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#2463A6] text-white text-sm font-medium hover:bg-[#1b4e84] cursor-pointer"
              >
                Save Obligation
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-[#14243A]">Scheduled Obligations</h3>
            </div>
            {obligations.length === 0 ? (
              <div className="p-6 text-sm text-[#5C6B7A]">No obligations recorded yet.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#EEF4F8] text-xs uppercase text-[#5C6B7A]">
                  <tr>
                    <th className="px-4 py-3">Due Date</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Counterparty</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {obligations.map((ob) => (
                    <tr key={ob.id}>
                      <td className="px-4 py-3 whitespace-nowrap">{ob.due_date}</td>
                      <td className="px-4 py-3 font-medium">{ob.description}</td>
                      <td className="px-4 py-3 capitalize">{ob.obligation_type}</td>
                      <td className="px-4 py-3 text-[#5C6B7A]">{ob.counterparty ?? '—'}</td>
                      <td className="px-4 py-3 capitalize">{ob.status}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">
                        {formatMoney(ob.amount, ob.currency)}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleMarkObligationPaid(ob)}
                          className="text-xs px-2 py-1 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer"
                        >
                          {ob.status === 'paid' ? 'Reopen' : 'Mark Paid'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteObligation(ob.id)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'agriculture' && (
        <form
          onSubmit={handleAgricultureSubmit}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 max-w-3xl"
        >
          <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
            <Sprout className="h-5 w-5 text-[#148A83]" />
            <h2>Seasonal & Agricultural Cash-Flow Assumptions</h2>
          </div>
          <p className="text-sm text-[#5C6B7A]">
            Add expected harvest dates, buyer payments, and input costs to include seasonal cash
            flows in your forecast.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Crop / Batch Label
              </label>
              <input
                type="text"
                required
                value={cropName}
                onChange={(e) => setCropName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Expected Yield Note (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. 12 tons olive harvest"
                value={expectedYieldNote}
                onChange={(e) => setExpectedYieldNote(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Expected Harvest Date
              </label>
              <input
                type="date"
                required
                value={harvestDate}
                onChange={(e) => setHarvestDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Expected Buyer Payment Date
              </label>
              <input
                type="date"
                required
                value={buyerPaymentDate}
                onChange={(e) => setBuyerPaymentDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Expected Harvest Revenue ({business.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={expectedRevenue}
                onChange={(e) => setExpectedRevenue(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Buyer Name</label>
              <input
                type="text"
                placeholder="Cooperative or wholesale buyer"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Estimated Production / Input Costs ({business.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Fertilizer, fuel, labor"
                value={productionCosts}
                onChange={(e) => setProductionCosts(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                Input Cost Payment Date
              </label>
              <input
                type="date"
                required
                value={inputCostDate}
                onChange={(e) => setInputCostDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#148A83] text-white text-sm font-medium hover:bg-[#0f706a] cursor-pointer"
            >
              Add Seasonal Estimates
            </button>
          </div>
        </form>
      )}

      {activeTab === 'transactions' && (
        <div className="space-y-6">
          <form
            onSubmit={handleManualSubmit}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-base font-semibold text-[#14243A]">
              <PlusCircle className="h-4 w-4 text-[#2463A6]" />
              <h2>Add Manual Transaction or Expected Cash Flow</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Due Date (Optional)
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Type</label>
                <select
                  value={transactionType}
                  onChange={(e) => setTransactionType(e.target.value as TransactionType)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Amount ({(txCurrency.trim() || business.currency).toUpperCase()})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Currency (Default: {business.currency})
                </label>
                <input
                  type="text"
                  maxLength={10}
                  placeholder={business.currency}
                  value={txCurrency}
                  onChange={(e) => setTxCurrency(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              {txCurrency.trim() && txCurrency.trim().toUpperCase() !== business.currency && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                      Verified Rate (1 {txCurrency.trim().toUpperCase()} = ? {business.currency})
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      placeholder="e.g. 3.3500"
                      value={txExchangeRate}
                      onChange={(e) => setTxExchangeRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                      Rate Conversion Date
                    </label>
                    <input
                      type="date"
                      required
                      value={txRateDate}
                      onChange={(e) => setTxRateDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </>
              )}
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Description</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Harvest batch sale or supplier fertilizer invoice"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">Category</label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Counterparty
                </label>
                <input
                  type="text"
                  placeholder="Customer or supplier"
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C6B7A] mb-1">
                  Payment Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                  <option value="overdue">Overdue</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-sm text-[#14243A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isEstimate}
                  onChange={(e) => setIsEstimate(e.target.checked)}
                />
                Mark as future user estimate
              </label>

              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#2463A6] text-white text-sm font-medium hover:bg-[#1b4e84] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#14243A]">
                Stored Records ({transactions.length})
              </h2>
            </div>

            {transactions.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#5C6B7A]">
                No transactions stored yet for {business.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#EEF4F8] text-xs uppercase text-[#5C6B7A]">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3">Counterparty</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Source / Kind</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transactions.map((tx) => {
                      const editing = editingTxId === tx.id;
                      return (
                        <tr key={tx.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 whitespace-nowrap">{tx.transaction_date}</td>
                          <td className="px-4 py-3 font-medium text-[#14243A]">
                            {editing ? (
                              <input
                                type="text"
                                value={editTxDesc}
                                onChange={(e) => setEditTxDesc(e.target.value)}
                                className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            ) : (
                              tx.description
                            )}
                          </td>
                          <td className="px-4 py-3 text-[#5C6B7A]">{tx.counterparty ?? '—'}</td>
                          <td className="px-4 py-3 capitalize">
                            {editing ? (
                              <select
                                value={editTxStatus}
                                onChange={(e) => setEditTxStatus(e.target.value as PaymentStatus)}
                                className="rounded border border-slate-300 px-2 py-1 text-xs"
                              >
                                <option value="paid">Paid</option>
                                <option value="pending">Pending</option>
                                <option value="overdue">Overdue</option>
                              </select>
                            ) : (
                              tx.payment_status
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                                tx.is_estimate
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              {tx.is_estimate ? 'Estimate' : tx.source.replace('_', ' ')}
                            </span>
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${
                              tx.transaction_type === 'income'
                                ? 'text-[#148A83]'
                                : 'text-[#14243A]'
                            }`}
                          >
                            {editing ? (
                              <input
                                type="number"
                                step="0.01"
                                value={editTxAmount}
                                onChange={(e) => setEditTxAmount(e.target.value)}
                                className="w-24 rounded border border-slate-300 px-2 py-1 text-xs text-right"
                              />
                            ) : (
                              <div>
                                <span>
                                  {tx.transaction_type === 'income' ? '+' : '-'}
                                  {formatMoney(tx.amount, tx.currency)}
                                </span>
                                {tx.original_amount && tx.original_currency && (
                                  <div className="text-[10px] font-normal text-[#5C6B7A]">
                                    ({tx.original_amount} {tx.original_currency} @ {tx.exchange_rate})
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                            {editing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveTxEdit(tx.id)}
                                  className="text-xs px-2 py-1 rounded bg-[#148A83] text-white cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTxId(null)}
                                  className="text-xs px-2 py-1 rounded border border-slate-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTxId(tx.id);
                                    setEditTxDesc(tx.description);
                                    setEditTxAmount(tx.amount);
                                    setEditTxStatus(tx.payment_status);
                                  }}
                                  title="Edit record"
                                  className="text-slate-400 hover:text-[#2463A6] cursor-pointer"
                                >
                                  <Edit3 className="h-4 w-4 inline" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTx(tx.id)}
                                  title="Delete record"
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4 inline" />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
