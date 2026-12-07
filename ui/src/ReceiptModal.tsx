import { CurrencyPicker } from './components/ui/CurrencyPicker';
import { numericTextError } from './numericText.mjs';
import { NumericInput } from './components/ui/NumericInput';
import { displayDateTime, uiLabel } from './i18n.mjs';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/select';
import { Textarea } from './components/ui/textarea';
import { add, sub, sum, formatMoney, compare, receiptVatPreview } from './decimal.mjs';
import DocumentViewer from './DocumentViewer';
import OcrTextPicker, { receiptOcrFields } from './OcrTextPicker';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { ReceiptOcrSlot } from './ReceiptOcrProposals';
import { equivalentOcrValue, type OcrProposal, type OcrProposalHint } from './receiptOcrPresentation.mjs';
import { X, Receipt, FileText, WalletCards, Building2, ShieldCheck, ArrowUpRight, ArrowUp } from 'lucide-react';
import { ReceiptWorkbenchNavigator } from './components/ui/ReceiptWorkbenchNavigator';
import { receiptZoneIssues, receiptZones, type ReceiptZone } from './receiptWorkbench.mjs';
import { api } from './api';
import { Field } from './Fields';
import { ocrFieldLabel } from './OcrLabels';
import { attentionFields, fieldProvenance } from './receiptProvenance.mjs';
import { draftVatRows, draftVatRate, UNMAPPED_VAT_ID } from './receiptDraftTaxes.mjs';
import { receiptCui, ocrReceiptCui } from './ocrCorrection.mjs';
import { receiptCurrencyOptions } from './receiptCurrencies.mjs';
import { stageEncryptedDraft, recoverEncryptedDrafts, clearOwnEncryptedDraftIfMatch,
  discardEncryptedDraft } from './encryptedDraft.mjs';
type Any = Record<string, any>;
export function newReceipt() {
  return {
    draftKey: crypto.randomUUID(),
    data: {
      supplier: '',
      cui: null,
      invoice: '',
      date: new Date().toISOString().slice(0, 10),
      country: 'RO',
      documentType: 'Receipt',
      hasCompanyCui: null,
      supplierConfirmed: false,
      category: '',
      description: '',
      payment: 'Personal',
      cardId: null,
      costCenter: '',
      project: '',
      amount: 0,
      currency: 'RON',
      taxCurrency: 'RON',
      taxes: [],
    },
  };
}
export default function ReceiptModal({
  expense,
  reportPayment,
  reportCardId,
  reportCostCenter,
  reportHeaderReady = true,
  onEditReportDetails,
  employeeCostCenter,
  finance,
  ocrTools = false,
  financeReason = '',
  draftStorageKey,
  localDraftScope,
  masters,
  label,
  t,
  busy,
  onClose,
  onSeparateReceipts,
  onDiscard,
  save,
  saveDraft,
  onSourceSelected,
  inline = false,
}: Any) {
  // Older saved receipts stripped RO while keeping their VAT treatment.
  // Preserve that historical treatment when reopening; new printed evidence
  // is never inferred to be VAT-registered from a bare code.
  const legacyRegistered = !!expense.id && expense.data.supplierVatRegistered == null &&
    expense.data.country === 'RO' && (expense.data.hasCompanyCui ?? expense.data.documentType === 'InvoiceWithCui') &&
    !!receiptCui(expense.data.cui);
  const initialCui = receiptCui(expense.data.cui);
  const [d, D] = useState<Any>({
    ...expense.data,
    cui: legacyRegistered && initialCui && !initialCui.startsWith('RO') ? 'RO' + initialCui : expense.data.cui,
    // Existing expense keeps its allocation; each NEW receipt defaults to the
    // employee's database assignment, independently from the header choice.
    costCenter: expense.id
      ? (expense.data.costCenter || '')
      : (employeeCostCenter || expense.data.costCenter || reportCostCenter || ''),
    hasCompanyCui:
      expense.data.hasCompanyCui === null ? null : expense.data.hasCompanyCui ??
      (expense.data.documentType === 'InvoiceWithCui'
        ? true
        : expense.data.documentType === 'InvoiceWithoutCui'
          ? false
          : null),
  });
  const [draftError, DraftError] = useState('');
  const [financeFxMode, FinanceFxMode] = useState<'none'|'rate'|'ron'>('none');
  const [financeFxValue, FinanceFxValue] = useState('');
  const receiptFx = finance && d.currency !== 'RON' && financeFxMode !== 'none'
    ? {rate:financeFxMode==='rate'?financeFxValue:null,ronAmount:financeFxMode==='ron'?financeFxValue:null}
    : null;
  const [original, Original] = useState<any | null>(expense.sourceOriginal || null);
  const [focusedSource, FS] = useState<any | null>(null),
    [focusedPage, FP] = useState(expense.ocrCandidate?.pages?.[0] || 1),
    [focusedToken, FT] = useState(0);
  const [scanField, ScanField] = useState('hasCompanyCui');
  const [scanRequest, ScanRequest] = useState(0);
  const [proposalHost, ProposalHost] = useState<HTMLDivElement | null>(null);
  const [sourceOpen, SourceOpen] = useState(false);
  const [sourceExpanded, SourceExpanded] = useState(true);
  const [proposalSlots,ProposalSlots]=useState<Record<string,HTMLElement>>({});
  const registerProposalSlot=useCallback((field:string,node:HTMLElement|null)=>ProposalSlots(old=>{
    if(node){return old[field]===node?old:{...old,[field]:node};}
    if(!old[field])return old;
    const next={...old};delete next[field];return next;
  }),[]);
  const [mappedValues, MappedValues] = useState<Record<string, string>>({});
  const [manualOverrides, ManualOverrides] = useState<string[]>([]);
  const [ocrSelecting, OcrSelecting] = useState(false);
  const manualEdits = useRef<Record<string, number>>({});
  const batchEditEpoch=useRef(0);
  const financeReasonReady = !finance || financeReason.trim().length >= 3;
  const canMapText = !!ocrTools && !!(expense.sourceGroupId && expense.sourceAttachmentId);
  const [lookup, Lookup] = useState<Any | null>(null);
  const [looking, Looking] = useState(false);
  useEffect(() => {
    if (expense.sourceOriginal) {
      Original(expense.sourceOriginal);
      return;
    }
    const old = expense.evidence?.find((e: Any) => e.scan === 'Clean');
    Original(
      old
        ? {
            ...old,
            url:
              old.mime === 'image/heic'
                ? '/api/reports/' + expense.reportId + '/documents/' + old.id + '/preview'
                : '/api/evidence/' + old.id,
            previewUrl:
              old.mime === 'image/heic'
                ? '/api/reports/' + expense.reportId + '/documents/' + old.id + '/preview'
                : null,
          }
        : null,
    );
  }, [expense.id, expense.sourceOriginal?.id]);
  const options = (kind: string) => {
    // Allocation choices are available even if OCR has not yet read the date.
    // The chosen date still controls the actual validation; do not extend
    // the same fallback to VAT mappings or fiscal policy.
    const allocation = ['expenseTypes', 'costCenters', 'projects'].includes(kind);
    const day = !d.date && allocation ? new Date().toISOString().slice(0, 10) : d.date;
    return masters.filter((m: Any) =>
      m.kind === kind && m.active &&
      (kind !== 'vat' || ![5, 19].includes(Number(JSON.parse(m.json).rate))) &&
      m.from <= day && (!m.to || m.to >= day));
  };
  const [taxes, Taxes] = useState<Any>(() =>
    Object.fromEntries(
      Array.from(
        new Set([
          0,
          11,
          21,
          ...masters
            .filter((m: Any) => m.kind === 'vat' && m.active)
            .map((m: Any) => Number(JSON.parse(m.json).rate)),
        ]),
      ).map((pct) => {
        const old = d.taxes.find(
          (x: Any) => draftVatRate({ rateId: x.rateId, printedRate: x.printedRate }, masters) === pct,
        );
        return [
          pct,
          { ...old, rateId: old?.rateId || '', base: old?.base ?? 0, vat: old?.vat ?? 0 },
        ];
      }),
    ),
  );
  const [states, States] = useState<Any>({ project: 'OPTIONAL', costCenter: 'REQUIRED' });
  const [manualFields, ManualFields] = useState<string[]>([]);
  const [encryptedBackups, EncryptedBackups] = useState<Any[]>([]);
  const [localBackupError, LocalBackupError] = useState('');
  const [ocrVerified, OcrVerified] = useState(false);
  const [draftReady, DR] = useState(false),
    [draftStatus, DS] = useState(''),
    [draftConflictServer, DraftConflictServer] = useState<Any | null>(null),
    [draftSaveFailed, DraftSaveFailed] = useState(false);
  const lastSaved = useRef('');
  const draftRevision = useRef(0);
  const draftConflicted = useRef(false);
  const saving = useRef(false);
  const modified = useRef(false);
  const requestCloseRef = useRef<() => void>(() => {});
  const saveNextRequested = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const receiptFormId = React.useId();
  const footerStatusId = React.useId();
  const nextStepRef = useRef<HTMLElement>(null);
  const [submitting, Submitting] = useState(false);
  const [saveAttempted, SaveAttempted] = useState(false);
  const [blockedFocus, BlockedFocus] = useState(0);
  const [nativeError, NativeError] = useState('');
  const [activeReceiptZone, ActiveReceiptZone] = useState<ReceiptZone>('details');
  const lastFormZone = useRef<ReceiptZone>('details');
  const lastFormControl = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const draftQueue = useRef<Promise<any>>(Promise.resolve());
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraft = useRef<{ data: Any; taxes: Any; sourceVersion?: number }>({
    data: d, taxes, sourceVersion: expense.ocrVersion,
  });
  latestDraft.current = { data: d, taxes, sourceVersion: expense.ocrVersion };
  // Crash recovery is opt-in on restore. Never prefer local over server silently.
  useEffect(() => {
    if (!localDraftScope || expense.id) return;
    let active = true;
    recoverEncryptedDrafts(localDraftScope)
      .then((records) => { if (active) EncryptedBackups(records); })
      .catch(() => { if (active) LocalBackupError(t(
        'Recuperarea criptată locală nu este disponibilă în acest browser.',
        'Encrypted local recovery is unavailable in this browser.')); });
    return () => { active = false; };
  }, [localDraftScope, expense.id]);
  useEffect(() => {
    if (!draftReady || !modified.current || !localDraftScope || expense.id) return;
    const timer = setTimeout(() => {
      void stageEncryptedDraft(localDraftScope, latestDraft.current)
        .catch(() => LocalBackupError(t(
          'Copierea criptată locală a eșuat; păstrează fila deschisă până se salvează pe server.',
          'Encrypted local backup failed; keep the tab open until server save succeeds.')));
    }, 150);
    return () => clearTimeout(timer);
  }, [d, taxes, draftReady, localDraftScope, expense.id]);
  // A current snapshot is persisted on close, even if a debounce timer has
  // not fired. The queue serializes optimistic revisions across rapid edits.
  const persistDraft = () => {
    if (!draftReady || !draftStorageKey || expense.id) return Promise.resolve();
    if (draftConflicted.current)
      return Promise.reject(new Error(t('Ciorna a fost modificată într-o altă filă. Reîncarcă versiunea salvată înainte de a continua.','The draft was changed in another tab. Reload the saved version before continuing.')));
    const value = latestDraft.current;
    const json = JSON.stringify(value);
    if (lastSaved.current === json) return draftQueue.current;
    const next = draftQueue.current.catch(() => {}).then(async () => {
      if (draftConflicted.current) throw new Error(t('Ciorna a fost modificată într-o altă filă. Reîncarcă versiunea salvată înainte de a continua.','The draft was changed in another tab. Reload the saved version before continuing.'));
      // Stage before network send, retaining recoverable bytes after a crash.
      if (localDraftScope) try { await stageEncryptedDraft(localDraftScope, value); }
      catch { LocalBackupError(t('Copie criptată indisponibilă', 'Encrypted backup unavailable')); }
      const saved = await api('/preferences/' + draftStorageKey, 'PUT',
        { ...value, draftRevision: draftRevision.current });
      draftRevision.current = Number(saved.draftRevision);
      lastSaved.current = json;
      if (localDraftScope) void clearOwnEncryptedDraftIfMatch(localDraftScope, value).catch(() => {});
      DraftSaveFailed(false);
      DS(t('Ciornă salvată automat', 'Draft autosaved'));
    }).catch(async (error: Error) => {
      DraftSaveFailed(true);
      if (error.message.includes('altă filă') || error.message.includes('another tab')) {
        draftConflicted.current = true;
        DS(t('Conflict între file: modificările locale nu au fost suprascrise.',
          'Conflict between tabs: local edits have not been overwritten.'));
        try {
          DraftConflictServer(await api('/preferences/' + draftStorageKey));
        } catch { /* On session expiry, local copy remains visible. */ }
      } else {
        DS(t('Nu s-a putut salva. Verifică sesiunea/conexiunea și reîncearcă.',
          'Save failed. Check connection/session and retry.'));
      }
      throw error;
    });
    draftQueue.current = next;
    return next;
  };
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    if (inline) {
      // Keep the report visible and scroll the embedded form into view.
      // Never restore focus to a removed/disabled button after saving.
      titleRef.current?.focus({preventScroll: true});
      titleRef.current?.scrollIntoView({block:'start'});
      return () => {
        if (previouslyFocused?.isConnected && !previouslyFocused.matches(':disabled'))
          previouslyFocused.focus({preventScroll:true});
      };
    }
    // Only the active dialog may be reached by sequential keyboard navigation.
    // Inert siblings prevent background controls from leaking into the focus order.
    const dialog = dialogRef.current;
    const overlay = dialog?.parentElement;
    const siblings = overlay ? Array.from(overlay.parentElement?.children || []) : [];
    const prior = siblings.filter((element): element is HTMLElement =>
      element instanceof HTMLElement && element !== overlay)
      .map(element => ({ element, inert: element.inert }));
    prior.forEach(({ element }) => { element.inert = true; });
    titleRef.current?.focus();
    return () => {
      prior.forEach(({ element, inert }) => { element.inert = inert; });
      previouslyFocused?.focus();
    };
  }, [inline]);
  useEffect(() => {
    let active = true;
    if (!draftStorageKey || expense.id) {
      DR(true);
      return;
    }
    api('/preferences/' + draftStorageKey)
      .then((saved) => {
        if (
          active &&
          !modified.current &&
          saved.data &&
          (!expense.sourceGroupId || saved.sourceVersion === expense.ocrVersion) &&
          (!expense.ocrCandidate || expense.sourceGroupId) &&
          (!expense.sourceAttachmentId || expense.sourceGroupId)
        ) {
          D((current: Any) => {
            const merged = { ...current, ...saved.data };
            // Only fill missing keys from an old draft schema. An explicitly
            // cleared value is a user decision, not a missing OCR proposal.
            for (const [key, source] of Object.entries(expense.ocrCandidate?.fields || {}) as [string, Any][]) {
              // Classification must remain an explicit boolean or null. OCR
              // text cannot turn an unanswered draft into a tax decision.
              if (key === 'hasCompanyCui' || key === 'description' || key === 'supplier') continue;
              if (!Object.prototype.hasOwnProperty.call(saved.data, key) && (merged[key] === '' || merged[key] == null) && source.value != null)
                merged[key] = source.value;
            }
            if (!Object.prototype.hasOwnProperty.call(saved.data, 'supplier') && merged.supplier === expense.ocrCandidate?.fields?.supplier?.value) merged.supplier = '';
            if (merged.country === 'RO' && typeof merged.hasCompanyCui !== 'boolean') merged.hasCompanyCui = null;
            if (expense.sourceGroupId && typeof merged.cui === 'string' && /^R0/i.test(merged.cui.trim()))
              merged.cui = ocrReceiptCui(merged.cui) ?? merged.cui;
            return merged;
          });
          Taxes(saved.taxes || taxes);
          DS(t('Ciornă restaurată', 'Draft restored'));
        }
        if (active) {
          // The server-side revision is metadata, not part of the editable draft.
          // Compare only user-visible fields to avoid a spurious autosave on load.
          lastSaved.current = saved.data
            ? JSON.stringify({ data: saved.data, taxes: saved.taxes, sourceVersion: saved.sourceVersion })
            : '';
          draftRevision.current = Number(saved.draftRevision || 0);
          DR(true);
        }
      })
      .catch(() => {
        if (active) DR(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!draftReady || !draftStorageKey || expense.id || saving.current || draftConflicted.current) return;
    const json = JSON.stringify(latestDraft.current);
    if (json === lastSaved.current) return;
    const timer = setTimeout(() => {
      if (saving.current) return;
      DS(t('Se salvează ciorna…', 'Saving draft…'));
      void persistDraft().catch(() => {}); // UI keeps error and local draft.
    }, 800);
    draftTimer.current = timer;
    return () => clearTimeout(timer);
  }, [d, taxes, draftReady]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        api(
          '/rules?' +
            new URLSearchParams({
              date: d.date,
              country: d.country,
              documentType: d.documentType,
              category: d.category,
              payment: d.payment,
              currency: d.currency,
              hasCompanyCui: String(d.hasCompanyCui),
              supplierVatRegistered: String(receiptCui(d.cui)?.startsWith('RO') ?? null),
            }),
        )
          .then((result) => {
            if (active) States(result);
          })
          .catch(() => {}),
      150,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [d.date, d.country, d.documentType, d.category, d.payment, d.currency, d.hasCompanyCui, d.cui]);
  useEffect(() => {
    if (reportPayment)
      D((old) => ({
        ...old,
        payment: reportPayment,
        cardId: reportPayment === 'CompanyCard' ? reportCardId : null,
      }));
  }, [reportPayment, reportCardId, draftReady]);
  const requestClose = async (finish: () => void = onClose) => {
    if (saving.current || busy || ocrSelecting) return;
    if (!modified.current) { finish(); return; }
    if (expense.id || !draftStorageKey) {
      if (window.confirm(t('Închizi fără salvarea modificărilor?', 'Discard unsaved changes?')))
        finish();
      return;
    }
    // Never silently discard text after network loss, expired session,
    // another tab's edit or an unflushed debounce.
    if (draftConflicted.current) {
      DraftError(t('Conflict: copiază ciorna locală și compar-o cu versiunea serverului.',
        'Conflict: copy the local draft and compare it with the server version.'));
      return;
    }
    if (!draftReady) {
      DraftError(t('Ciorna încă se încarcă; nu închide până la finalizarea sincronizării.',
        'Draft is loading; do not close before synchronization completes.'));
      return;
    }
    saving.current = true;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    try {
      await draftQueue.current.catch(() => {});
      await persistDraft();
      finish();
    } catch {
      DraftError(t('Ciorna nu a putut fi salvată. Formularul rămâne deschis; reîncearcă după autentificare/conectare.',
        'Draft could not be saved. The form stays open; retry after signing in/reconnecting.'));
    } finally {
      saving.current = false;
    }
  };
  // Cancel is different from closing/saving a recoverable draft. Discard
  // explicitly updates the server's review state and clears only this
  // editor's draft revision (never a newer revision in another tab).
  const discardReceipt = async () => {
    if (!onDiscard || expense.id) { await requestClose(); return; }
    if (saving.current || busy || ocrSelecting || !draftReady) return;
    if (!window.confirm(t('Renunți la acest bon și la datele nesalvate? Celelalte bonuri rămân intacte.', 'Discard this receipt and its unsaved data? Other receipts will remain unchanged.'))) return;
    if (draftConflicted.current) {
      DraftError(t('Ciorna a fost modificată în altă filă. Actualizează înainte de a renunța.', 'The draft changed in another tab. Refresh before discarding.'));
      return;
    }
    saving.current = true;
    Submitting(true);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    const snapshot = latestDraft.current;
    try {
      await draftQueue.current.catch(() => {});
      await onDiscard();
      modified.current = false;
      if (draftStorageKey) {
        try {
          const cleared = await api('/preferences/' + draftStorageKey, 'PUT', { draftRevision: draftRevision.current });
          draftRevision.current = Number(cleared.draftRevision || 0);
        } catch { /* Do not erase a newer concurrent draft; server group is discarded. */ }
      }
      if (localDraftScope) await clearOwnEncryptedDraftIfMatch(localDraftScope, snapshot).catch(() => {});
      onClose();
    } catch (error) {
      DraftError((error as Error).message || t('Nu s-a putut elimina bonul. Reîncearcă.', 'Could not discard receipt. Try again.'));
    } finally {
      saving.current = false;
      Submitting(false);
    }
  };
  requestCloseRef.current = requestClose;
  const set = (key: string, value: any) => D((old) => ({ ...old, [key]: value }));
  const domestic = d.country === 'RO',
    identifiesSupplier = domestic && d.hasCompanyCui === true;
  const supplierCode = receiptCui(d.cui);
  const supplierRegistration = supplierCode === null ? null : supplierCode.startsWith('RO');
  // A missing RO prefix is not evidence that the printed paid VAT is absent.
  const printedPaidVat = Object.values(taxes).some((row: any) => Number(row?.vat || 0) !== 0);
  const vat = identifiesSupplier && (supplierRegistration !== false || printedPaidVat);
  const classificationReady = !!d.country && (!domestic || d.hasCompanyCui === true || d.hasCompanyCui === false);
  const ocrFields = receiptOcrFields(domestic, identifiesSupplier, vat && (!d.vatTreatment || d.vatTreatment === 'STANDARD'));
  const ocrWorkspaceReady = canMapText;
  const activeScanField = ocrFields.includes(scanField) ? scanField : ocrFields[0];
  // Currency entry is independent of permission to select raw OCR text.
  const manualCurrencies = receiptCurrencyOptions(masters, d.currency);
  const setManualCurrency = (value: string) => {
    batchEditEpoch.current++;
    modified.current = true;
    OcrVerified(false);
    ManualFields(old => old.includes('currency') ? old : [...old, 'currency']);
    manualEdits.current.currency = (manualEdits.current.currency || 0) + 1;
    ManualOverrides(old => old.includes('currency') ? old : [...old, 'currency']);
    NativeError('');
    D((old: Any) => ({...old, currency: value, taxCurrency: value}));
  };
  const companyPolicy = masters.find((m: Any) => m.kind === 'policies' && m.code === 'company' &&
    m.active && (!d.date || m.from <= d.date && (!m.to || m.to >= d.date)));
  const companyCui = companyPolicy ? String(JSON.parse(companyPolicy.json).cui || '').replace(/\D/g, '') : '';
  const supplierIsCompany = !!companyCui && supplierCode?.replace(/^RO/, '') === companyCui;
  const officialSupplierName = lookup?.date === d.date && supplierCode?.replace(/^RO/, '') === lookup?.cui
    ? String(lookup?.name || '') : '';
  const supplierFormatRo = 'Format CUI incorect: folosește RO urmat de cifre (de exemplu RO 12345) sau numai cifre. Nu folosi alte litere, semne sau spații între cifre.';
  const supplierFormatEn = 'Incorrect tax ID format: enter RO followed by digits (for example RO 12345) or digits only. No other letters, symbols or spaces between digits.';
  const proposedCompanyCui = expense.ocrCandidate?.fields?.hasCompanyCui?.value;
  const changeClassification = (country: string, hasCompanyCui: boolean | null) => {
    modified.current = true;
    OcrVerified(false);
    D((old: Any) => ({
      ...old, country, hasCompanyCui,
      supplierConfirmed: old.country === country && old.hasCompanyCui === hasCompanyCui ? old.supplierConfirmed : false,
      taxCurrency: old.currency,
      // Keep suggestions in the open form when toggling; non-VAT saves
      // already remove the inapplicable supplier CUI and tax rows.
      ...(country !== 'RO' || hasCompanyCui !== true ? { vatTreatment: 'STANDARD', vatExplanation: null } : {}),
    }));
  };
  useEffect(() => {
    if (inline) return; // Inline form must not intercept keyboard shortcuts globally.
    const listener = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestCloseRef.current();
      }
      if (e.key === 'Tab') {
        const elements = Array.from(
          dialogRef.current?.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, iframe, [tabindex]:not([tabindex="-1"])',
          ) || [],
        ).filter((el) => el.getClientRects().length > 0
          && !el.hasAttribute('disabled') && !el.closest('[inert]'));
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && (document.activeElement === first
          || !dialogRef.current?.contains(document.activeElement))) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && (document.activeElement === last
          || !dialogRef.current?.contains(document.activeElement))) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [inline]);
  useEffect(() => {
    let active = true;
    if (!expense.id && expense.reportId && d.date)
      api(
        '/reports/' +
          expense.reportId +
          '/expense-defaults?' +
          new URLSearchParams({ date: d.date }),
      )
        .then((value) => {
          if (active)
            D((old) => ({
              ...old,
              costCenter: old.costCenter || value.costCenter || '',
              project: old.project || value.project || '',
            }));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [expense.reportId, d.date]);
  useEffect(() => {
    const cc = options('costCenters');
    if (!d.costCenter && cc.length === 1) set('costCenter', cc[0].code);
  }, [masters, d.date]);
  useEffect(() => {
    let active = true;
    Lookup(null);
    if (!draftReady || !identifiesSupplier || !supplierCode || supplierIsCompany || !d.date) {
      Looking(false);
      return;
    }
    const cui = supplierCode.replace(/^RO/, '');
    const date = String(d.date);
    const applyName = (name: string) => {
      if (!active || !name.trim()) return;
      Lookup({cui,date,name});
      D(old => receiptCui(old.cui)?.replace(/^RO/, '') === cui && old.date === date
        ? {...old, supplier:name} : old);
    };
    Looking(true);
    const timer = setTimeout(async () => {
      try {
        let local: Any | null = null;
        try {
          local = await api('/suppliers/lookup?' + new URLSearchParams({cui:supplierCode,date}));
        } catch { /* A failed local lookup must still try the registry. */ }
        if (!active) return;
        if (local?.found && String(local.cui) === cui && String(local.name || '').trim())
          applyName(String(local.name));
        else {
          const registry = await api('/suppliers/validate','POST',{cui:supplierCode,date});
          if (active && registry.valid === true && registry.name)
            applyName(String(registry.name));
        }
      } catch { /* Unavailable registry: the user may enter a verified name manually. */ }
      finally { if (active) Looking(false); }
    }, 250);
    return () => {active=false; clearTimeout(timer);};
  }, [d.date, identifiesSupplier, supplierCode, supplierIsCompany, draftReady]);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      const changed =
        modified.current &&
        (expense.id
          ? JSON.stringify(d) !== JSON.stringify(expense.data)
          : JSON.stringify({
              data: d,
              taxes,
              sourceVersion: expense.ocrVersion,
            }) !== lastSaved.current);
      if (changed && !saving.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [d, taxes]);
  const vatDateReady = /^\d{4}-\d{2}-\d{2}$/.test(d.date || '');
  const rates = (pct: number) =>
    options('vat').filter((m: Any) => Number(JSON.parse(m.json).rate) === pct);
  const taxRows = Array.from(
    new Set<number>([
      0,
      11,
      21,
      ...options('vat').map((m: Any) => Number(JSON.parse(m.json).rate)),
    ]),
  ).map((pct) => ({
    ...(taxes[pct] || { base: 0, vat: 0 }),
    pct,
    rateId: rates(pct).some((m: Any) => m.id === taxes[pct]?.rateId)
      ? taxes[pct].rateId
      : rates(pct).length === 1 ? rates(pct)[0].id : '',
  }));
  const [vatRetry, VatRetry] = useState(0);
  const [vatCheck, VatCheck] = useState<Any | null>(null),
    [vatPending, VatPending] = useState(false),
    [vatCheckError, VatCheckError] = useState('');
  const zeroRated = taxes[0]?.zeroRated ?? (taxes[0]?.state === 2 || compare(taxes[0]?.base || '0', '0') !== 0);
  const instantVat = receiptVatPreview(taxRows, d.amount, zeroRated);
  const used = taxRows.filter(row => row.pct === 0 ? zeroRated :
    instantVat.bases[row.pct] !== null && compare(row.vat || '0', '0') !== 0);
  const blankTax = taxRows.some(row => row.pct !== 0 && instantVat.bases[row.pct] === null);
  const grossReady = instantVat.expected !== null && compare(instantVat.expected, '0') !== 0;
  const standardVat = !d.vatTreatment || d.vatTreatment === 'STANDARD';
  const localTaxError = vat && (!vatDateReady || !grossReady || blankTax || used.length === 0 || instantVat.zeroInvalid);
  // A printed VAT percentage is valid evidence even if Finance has not
  // configured a unique effective accounting mapping.
  const canValidateVat = vat && vatDateReady && grossReady &&
    (!standardVat || !blankTax);
  const submittedTaxes = used.map(row => ({
    ...row, rateId: row.rateId || UNMAPPED_VAT_ID,
    printedRate: row.rateId ? undefined : row.pct,
    base: '0', vat: String(row.vat || '0'), state: row.pct === 0 ? 2 : 3,
  }));
  const validationKey = JSON.stringify({
    ...d, supplierVatRegistered: identifiesSupplier ? supplierRegistration : null,
    calculateVatBases: true, taxCurrency: d.currency, amount: String(d.amount),
    taxes: d.vatTreatment && d.vatTreatment !== 'STANDARD' ? [] : submittedTaxes,
  });
  useEffect(() => {
    let active = true;
    VatCheck(null);
    VatCheckError('');
    if (!canValidateVat) {
      VatPending(false);
      return;
    }
    VatPending(true);
    const timer = setTimeout(() => {
      api('/vat-validation' + (finance ? '' : '?entry=true'), 'POST', JSON.parse(validationKey))
        .then((result) => {
          if (active) VatCheck({ ...result, key: validationKey });
        })
        .catch((e) => {
          if (active) VatCheckError((e as Error).message);
        })
        .finally(() => {
          if (active) VatPending(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [validationKey, canValidateVat, vatRetry, finance]);
  const validationCurrent = canValidateVat && vatCheck?.key === validationKey;
  const calculatedTaxes: Any[] = validationCurrent ? vatCheck?.taxes || [] : [];
  // Even with no effective mapping, show the bases and gross comparison.
  // Never send this provisional arithmetic in place of server validation.
  const baseFor = (row: Any): string | null => validationCurrent
    ? String(calculatedTaxes.find(tax => tax.printedRate != null
        ? Number(tax.printedRate) === row.pct : tax.rateId === row.rateId)?.base ?? '0')
    : instantVat.bases[row.pct] ?? null;
  const totalFor = (row: Any): string | null => validationCurrent
    ? add(baseFor(row) ?? '0', row.vat || '0')
    : instantVat.totals[row.pct] ?? null;
  const reconstructed = validationCurrent
    ? sum(calculatedTaxes.map(row => add(row.base || '0', row.vat || '0')))
    : instantVat.reconstructed;
  const expected = instantVat.expected;
  const difference = reconstructed !== null && expected !== null ? sub(reconstructed, expected) : null;
  const vatDisplayDecimals = validationCurrent ? vatCheck?.calculation?.policy?.exponent ?? 2 : 2;
  const displayVatMoney = (value: string | null) => value === null ? '—' :
    formatMoney(value,t('ro-RO','en-GB'),vatDisplayDecimals) + ' ' + d.currency;
  const arithmeticError = difference !== null && compare(difference, '0') !== 0;
  const visibleVatIssues: Any[] = (vatCheck?.issues || []).filter((p: Any) => finance || p.code !== 'vat_mapping');
  const taxError =
    vat &&
    ((!vatDateReady || (standardVat && localTaxError)) ||
      vatPending ||
      !validationCurrent ||
      !!vatCheckError ||
      visibleVatIssues.some((p: Any) => p.blocking));
  const supplierError = identifiesSupplier && (!supplierCode || supplierIsCompany);
  // Keep the entire receipt editable and explain every blocked final action.
  const missingFields: {key: string; label: string}[] = [];
  const missing = (condition: boolean, key: string, ro: string, en: string) => {
    if (condition) missingFields.push({key, label: t(ro, en)});
  };
  missing(!reportHeaderReady, 'reportHeader', 'Completează și salvează datele generale ale decontului: scop, plată, centru de cost.', 'Complete and save the report header: purpose, payment, cost centre.');
  missing(!expense.id && (!expense.sourceOriginal || expense.sourceOriginal.scan !== 'Clean'), 'evidence',
    'Încarcă fotografia sau PDF-ul bonului și așteaptă scanarea înainte de salvare.',
    'Upload the receipt photo or PDF and wait for scanning before saving.');
  missing(!d.country, 'country', 'Țara furnizorului', 'Supplier country');
  missing(domestic && !classificationReady, 'hasCompanyCui', 'Precizează dacă bonul are CUI-ul companiei', 'Specify whether the company VAT ID is printed');
  missing(!vatDateReady, 'date', 'Completează data bonului / documentului', 'Enter receipt / document date');
  missing(vatDateReady && d.date > new Date().toISOString().slice(0, 10), 'date', 'Data bonului nu poate fi în viitor', 'The receipt date cannot be in the future');
  missing(!d.currency || !/^[A-Z]{3}$/.test(d.currency), 'currency', 'Moneda bonului: alege codul de 3 litere (ex. RON)', 'Receipt currency: choose a 3-letter code (e.g. RON)');
  missing(!grossReady, 'amount', 'Totalul bonului: număr diferit de zero, cu punct pentru zecimale (ex. 12.50).', 'Receipt total: nonzero number, using a decimal point (e.g. 12.50).');
  missing(!d.category && !(vatDateReady && !options('expenseTypes').length), 'category', 'Selectează tipul cheltuielii.', 'Select the expense category.');
  missing(vatDateReady && !options('expenseTypes').length, 'category',
    'Nu există tipuri de cheltuieli active la data ' + d.date + '. Administratorul trebuie să configureze nomenclatorul. În instalarea locală de test, inițializează datele demo.',
    'No expense categories are active on ' + d.date + '. Ask the administrator to configure the master data. In a local test installation, initialize the demo data.');
  missing(!!d.category && vatDateReady && options('expenseTypes').length > 0 && !options('expenseTypes').some((m: Any) => m.code === d.category), 'category', 'Tipul cheltuielii nu este disponibil la data documentului; alege unul din listă.', 'The category is not available on the document date; choose one from the list.');
  missing(!String(d.description || '').trim() || String(d.description || '').length > 1000, 'description', 'Descriere / justificare', 'Description / business justification');
  missing(!d.costCenter && !(vatDateReady && !options('costCenters').length), 'costCenter', 'Selectează centrul de cost al bonului.', 'Select the receipt cost centre.');
  missing(vatDateReady && !options('costCenters').length, 'costCenter',
    'Nu există centre de cost active la data ' + d.date + '. Administratorul trebuie să configureze nomenclatorul. În instalarea locală de test, inițializează datele demo.',
    'No cost centres are active on ' + d.date + '. Ask the administrator to configure the master data. In a local test installation, initialize the demo data.');
  missing(!!d.costCenter && vatDateReady && options('costCenters').length > 0 && !options('costCenters').some((m: Any) => m.code === d.costCenter), 'costCenter', 'Centrul de cost nu este disponibil la data documentului; alege unul din listă.', 'The cost centre is not available on the document date; choose one from the list.');
  missing(states.project === 'REQUIRED' && !d.project, 'project', 'Proiect obligatoriu', 'Required project');
  missing(!reportPayment && d.payment === 'CompanyCard' && !d.cardId, 'cardId', 'Cardul companiei', 'Company card');
  if (identifiesSupplier) {
    missing(!supplierCode, 'cui', !d.cui ? 'CUI furnizor (RO + cifre sau numai cifre)' : supplierFormatRo,
      !d.cui ? 'Supplier tax ID (RO + digits or digits only)' : supplierFormatEn);
    missing(supplierIsCompany, 'cui', 'CUI-ul furnizorului este identic cu cel al companiei. Alege codul furnizorului.',
      'The supplier tax ID matches our company tax ID. Enter the supplier ID.');
    missing(!String(d.supplier || '').trim(), 'supplier', 'Denumire furnizor', 'Supplier name');
    missing(String(d.supplier || '').length > 256, 'supplier', 'Denumirea furnizorului depășește 256 de caractere', 'Supplier name exceeds 256 characters');
    missing(!String(d.invoice || '').trim(), 'invoice', 'Număr bon / document', 'Receipt / document number');
    missing(String(d.invoice || '').length > 128, 'invoice', 'Numărul documentului depășește 128 de caractere', 'Document number exceeds 128 characters');

  }
  if (vat) {
    missing(!standardVat && !String(d.vatExplanation || '').trim(), 'vatExplanation', 'Justificare tratament TVA', 'VAT treatment explanation');
    if (!finance && standardVat) {
      for (const row of taxRows.filter(row => row.pct !== 0 && instantVat.bases[row.pct] === null))
        missing(true, 'tax:' + row.pct, 'TVA ' + row.pct + '%: introdu suma TVA tipărită sau 0 dacă nu există această cotă.', 'VAT ' + row.pct + '%: enter the printed VAT amount or 0 if this rate is absent.');
      missing(!blankTax && used.length === 0, 'tax:21',
        'Nu este introdusă nicio sumă TVA. Completează TVA-ul tipărit sau marchează pozițiile reale la 0%.', 'No VAT amount entered. Enter printed VAT or mark actual zero-rated items.');
      missing(instantVat.zeroInvalid, 'amount',
        'Totalul este mai mic decât bazele și TVA-ul introduse. Verifică totalul și TVA-ul.', 'Gross is smaller than the entered bases and VAT. Check total and VAT.');
    }
    if (!finance && validationCurrent) {
      for (const issue of visibleVatIssues.filter(p => p.blocking)) {
        const key = !standardVat ? 'vatExplanation' :
          issue.code === 'vat_currency' ? 'currency' :
          issue.code === 'vat_total' ? 'amount' : 'tax:21';
        missing(true, key, issue.ro, issue.en);
      }
    }
    missing(!finance && !!vatCheckError, standardVat ? 'tax:21' : 'vatExplanation',
      'Verificarea TVA nu a reușit: ' + vatCheckError, 'VAT validation failed: ' + vatCheckError);
  }
  missing(!financeReasonReady, 'financeReason', 'Motivul corecției Finance (în antet)', 'Finance correction reason (in header)');
  missing(!!receiptFx && !/^-?\d+(?:\.\d+)?$/.test(financeFxValue.trim()),
    'financeFx', 'Cursul sau suma finală RON', 'Exchange rate or final RON amount');
  missing(!!finance && !!expense.ocrCandidate && !ocrVerified, 'ocrVerified', 'Verificarea documentului original', 'Original document verification');
  missing(!!finance && !!d.accounting && !String(d.accounting?.mainAccount || '').trim(), 'accounting:mainAccount', 'Cont GL', 'GL account');
  missing(!!finance && !!d.accounting && !String(d.accounting?.localAccount || '').trim(), 'accounting:localAccount', 'Cont local', 'Local account');
  const waiting: string[] = [];
  if (submitting || busy) waiting.push(t('Salvarea / actualizarea decontului este în curs.', 'Saving / updating the report.'));
  if (ocrSelecting) waiting.push(t('Se aplică selecția OCR. Câmpurile rămân editabile.', 'Applying the OCR selection. Fields remain editable.'));
  if (!draftReady) waiting.push(t('Se încarcă ciorna salvată.', 'Loading the saved draft.'));

  if (!finance && vat && canValidateVat && !validationCurrent && !vatCheckError)
    waiting.push(t('Se verifică sumele și TVA-ul documentului.', 'Checking document amounts and VAT.'));
  const finalBlocked = !!(submitting || busy || ocrSelecting || !draftReady || !classificationReady || !financeReasonReady ||
    (!finance && taxError) || supplierError || missingFields.length);
  // Render the summary only after a failed final save. Focus it after
  // React commits the update, not while the panel is still hidden.
  const showSaveFeedback = !!(draftError || nativeError || (saveAttempted && !submitting && finalBlocked));
  const showBlockedReason = () => BlockedFocus(n => n + 1);
  useEffect(() => {
    if (!blockedFocus) return;
    nextStepRef.current?.scrollIntoView({block:'nearest'});
    nextStepRef.current?.focus({preventScroll:true});
  }, [blockedFocus]);
  const updateTax = (pct: number, key: string, value: any) =>
    Taxes((old: Any) => ({ ...old, [pct]: { ...old[pct], [key]: value } }));
  // Suggestions are navigation aids only. The original document remains the source of truth.
  const ocrShortcuts = (['date', 'invoice', 'cui', 'currency', 'amount'] as const)
    .filter((key) => identifiesSupplier || !['invoice', 'supplier', 'cui'].includes(key))
    .map((key) => ({ key, value: expense.ocrCandidate?.fields?.[key]?.value }))
    .filter((field) => field.value != null && String(field.value).trim().length > 0);
  const ocrTaxShortcuts =
    vat && (!d.vatTreatment || d.vatTreatment === 'STANDARD')
      ? (expense.ocrCandidate?.taxes || []).filter((tax: Any) =>
          taxRows.some((row) => row.pct === Number(tax.rate)),
        )
      : [];
  const focusOcrField = (key: string) => {
    if (key === 'reportHeader') { onEditReportDetails?.(); return; }
    const field = key === 'evidence' ? document.querySelector<HTMLElement>('.capture-panel .capture-heading button') :
      key === 'financeReason' ? document.querySelector<HTMLElement>('[data-finance-reason]') :
      dialogRef.current?.querySelector<HTMLElement>(`[data-ocr-field="${key}"]`);
    field?.scrollIntoView({ block: 'center' });
    field?.focus();
  };

  const showReceiptSource=(text:boolean)=>flushSync(()=>{SourceOpen(text);SourceExpanded(true);});
  const openSourceDrawer = () => showReceiptSource(true);
  const previewOcrField=(key:string)=>{
    if(expense.manualCountSlot)return;
    const field=key.startsWith('taxVat:')
      ? expense.ocrCandidate?.fields?.[key] || expense.ocrCandidate?.taxes?.find((tax:Any)=>Number(tax.rate)===Number(key.slice(7)))
      : expense.ocrCandidate?.fields?.[key];
    if(!field)return;
    if(field.page)FP(field.page);
    FS(field.box?{page:field.page,...field.box}:null);FT(n=>n+1);
  };
  const openTextField = (key: string) => {
    openSourceDrawer();
    const target = ocrFields.includes(key) ? key : ocrFields[0];
    ScanField(target);
    ScanRequest(n => n + 1);
    const picker = dialogRef.current?.querySelector<HTMLElement>('#receipt-ocr-text');
    if (window.matchMedia('(max-width:980px)').matches) picker?.scrollIntoView({block: 'start'});
    picker?.querySelector<HTMLElement>('h3')?.focus({preventScroll: true});
  };
  const focusNextField = (key: string) => {
    ScanField(key);
    ScanRequest(n => n + 1);
    const button = formRef.current?.querySelector<HTMLElement>('[data-ocr-target="' + key + '"]');
    button?.scrollIntoView({block: 'center'});
    button?.focus({preventScroll: true});
  };
  const isMapped = (key: string) => {
    if (manualOverrides.includes(key)) return false;
    const source = expense.ocrCandidate?.fields?.[key];
    const value = mappedValues[key] ??
      (['HumanTextSelected', 'HumanTextCorrected'].includes(source?.source) ? source?.value : undefined);
    const actual = key.startsWith('taxVat:') ? taxes[Number(key.slice(7))]?.vat : d[key];
    if (value == null || actual == null || String(actual) === '') return false;
    if (key === 'amount' || key.startsWith('taxVat:')) {
      try { return compare(actual, value) === 0; } catch { return false; }
    }
    return String(actual).trim() === String(value).trim();
  };
  const scanAction = (key: string) =>
    ocrWorkspaceReady && ocrFields.includes(key) ? (
      <>
      <button type="button" className={'ocr-scan-action' + (isMapped(key) ? ' ocr-associated' : '')}
        data-ocr-target={key} aria-pressed={activeScanField === key} disabled={busy || !draftReady}
        aria-label={t('Alege din textul OCR: ', 'Choose from OCR text: ') + ocrFieldLabel(key, t)}
        onClick={() => openTextField(key)}>
        {isMapped(key) ? t('Asociat', 'Mapped') + ' · OCR' : uiLabel('receiptReview','source',t)}</button>
      <ReceiptOcrSlot field={key} register={registerProposalSlot}/>
      </>
    ) : null;
  const trackedFields = identifiesSupplier
    ? ['date', 'invoice', 'cui', 'currency', 'amount']
    : ['date', 'currency', 'amount'];
  const needsAttention = expense.ocrCandidate
    ? attentionFields(d, expense.ocrCandidate.fields || {}, manualFields, ocrVerified, trackedFields)
    : [];
  const statusAction = (key: string) => {
    // Mapped fields already have their live status in the field-first list;
    // avoid a second (and potentially contradictory) provenance badge.
    if (!ocrTools || key === 'description') return null;
    if (canMapText && ocrFields.includes(key)) return scanAction(key);
    if (!expense.ocrCandidate) return null;
    if (key === 'project' && !d.project) return null;
    const state = fieldProvenance({
      value: d[key], source: expense.ocrCandidate?.fields?.[key] || null,
      changed: manualFields.includes(key), verified: ocrVerified,
      calculated: key === 'costCenter' || key === 'project',
    });
    const names: Record<string, [string, string]> = {
      unread: ['De verificat', 'Review'],
      ocr: ['Propus OCR', 'OCR proposal'],
      calculated: ['Calculat', 'Calculated'],
      manual: ['Manual', 'Manual'],
      verified: ['Verificat', 'Verified'],
    };
    return (
      <>
        <span className={'small receipt-provenance status-' + state}
          aria-label={t('Starea câmpului', 'Field status') + ': ' + t(...names[state])}>
          {t(...names[state])}
        </span>
        {scanAction(key)}
      </>
    );
  };
  const getSelectionContext = () => ({...manualEdits.current,__batchEditEpoch:batchEditEpoch.current});
  const applyText = async (field: string, value: string, context: Record<string, number>) => {
    // A user may keep typing or selecting while OCR requests are serialized.
    // Never overwrite a newer manual entry when a response arrives late.
    const changed = (key: string) => (manualEdits.current[key] || 0) !== (context[key] || 0);
    if (field === 'supplier' || changed(field) || (field === 'hasCompanyCui' && changed('country'))) {
      await onSourceSelected?.();
      return false;
    }
    modified.current = true;
    OcrVerified(false);
    MappedValues(old => ({...old, [field]: value}));
    ManualOverrides(old => old.filter(key => key !== field));
    if (field === 'hasCompanyCui') {
      // The server validated the selected row against configured company CUI.
      // Absence is an explicit manual decision, never inferred from OCR failure.
      if (value === 'true') changeClassification('RO', true);
    } else if (field.startsWith('taxVat:')) {
      updateTax(Number(field.split(':')[1]), 'vat', value);
    } else {
      D(old => {
        if (field === 'currency') return { ...old, currency: value, taxCurrency: value };
        if (field === 'date') return old.date === value ? old : { ...old, date: value, supplierConfirmed: false };
        // Apply the same supplier-confirmation reset as editing the CUI manually.
        if (field === 'cui' && String(old.cui || '') !== value)
          return { ...old, cui: value,
            supplier: receiptCui(old.cui)?.replace(/^RO/, '') === receiptCui(value)?.replace(/^RO/, '') ? old.supplier : '',
            supplierConfirmed: false };
        return { ...old, [field]: value };
      });
      ManualFields(old => old.includes(field) ? old : [...old, field]);
    }
    await onSourceSelected?.();
    return true;
  };
  const companyConfirmation = (
<Field
                  name={t(
                    'Bonul are înscris CUI-ul companiei?',
                    'Does the receipt show the company VAT ID?',
                  )}
                  note={companyCui
                    ? t('CUI companie: ', 'Company VAT ID: ') + companyCui
                    : t('CUI-ul companiei, nu al furnizorului.', 'Company VAT ID, not supplier VAT ID.')}
                  action={scanAction('hasCompanyCui')}
                >
                  <NativeSelect data-ocr-field="hasCompanyCui" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'hasCompanyCui')} form={receiptFormId} disabled={busy}
                    required
                    value={typeof d.hasCompanyCui !== 'boolean' ? '' : d.hasCompanyCui ? 'yes' : 'no'}
                    onChange={(e) => changeClassification('RO', e.target.value === '' ? null : e.target.value === 'yes')}
                  >
                    <option value="">{t('Selectează da sau nu', 'Select yes or no')}</option>
                    <option value="yes">
                      {t('Da, CUI-ul companiei apare pe bon', 'Yes, company VAT ID is printed')}
                    </option>
                    <option value="no">
                      {t(
                        'Nu, CUI-ul companiei nu apare pe bon',
                        'No, company VAT ID is not printed',
                      )}
                    </option>
                  </NativeSelect>
                </Field>
  );
  const receiptIdentity = (
              <div className="form-grid receipt-identity-grid">
              <Field name={t('Tip document', 'Document type')}>
                <NativeSelect form={receiptFormId} disabled={busy}
                  value={
                    ['InvoiceWithCui', 'InvoiceWithoutCui'].includes(d.documentType)
                      ? 'Invoice'
                      : d.documentType
                  }
                  onChange={(e) => { modified.current = true; OcrVerified(false); set('documentType', e.target.value === 'Invoice' ? 'InvoiceWithCui' : e.target.value); }}
                >
                  <option value="Receipt">{t('Bon fiscal', 'Receipt')}</option>
                  <option value="Invoice">{t('Factură', 'Invoice')}</option>
                  {options('documentTypes')
                    .filter(
                      (m: Any) =>
                        !['Receipt', 'Invoice', 'InvoiceWithCui', 'InvoiceWithoutCui'].includes(
                          m.code,
                        ),
                    )
                    .map((m: Any) => (
                      <option key={m.id} value={m.code}>
                        {label(m)}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
              <Field name={t('Furnizorul este din România?', 'Is the supplier from Romania?')}>
                <NativeSelect data-ocr-field="country" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'country')} form={receiptFormId} disabled={busy}
                  required
                  value={!d.country ? '' : domestic ? 'yes' : 'no'}
                  onChange={(e) => {
                    const country = e.target.value === 'yes' ? 'RO' : e.target.value === 'no' ? 'ZZ' : '';
                    changeClassification(country, country === 'RO' ? (d.country === 'RO' ? d.hasCompanyCui : null) : country ? false : null);
                  }}
                >
                  <option value="">
                    {t('Selectează țara furnizorului', 'Select supplier country')}
                  </option>
                  <option value="yes">{t('Da, din România', 'Yes, Romania')}</option>
                  <option value="no">{t('Nu, din străinătate', 'No, outside Romania')}</option>
                </NativeSelect>
              </Field>
              {!!d.country &&
                !domestic &&
                options('countries').some((m: Any) => m.code !== 'RO') && (
                  <Field name={t('Țara furnizorului (opțional)', 'Supplier country (optional)')}>
                    <NativeSelect data-ocr-field="country" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'country')} form={receiptFormId} disabled={busy} value={d.country} onChange={(e) => changeClassification(e.target.value, false)}>
                      <option value="ZZ">{t('Țară nespecificată', 'Unspecified country')}</option>
                      {options('countries')
                        .filter((m: Any) => m.code !== 'RO' && m.code !== 'ZZ')
                        .map((m: Any) => (
                          <option key={m.id} value={m.code}>
                            {label(m)}
                          </option>
                        ))}
                    </NativeSelect>
                  </Field>
                )}
              {domestic && companyConfirmation}
              </div>
  );
  // Same controls and handlers; only their position changes in the OCR editor.
  const categorySections = <>
            <section className="receipt-section" data-receipt-zone="category" tabIndex={-1}>
              <h3><FileText className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Tipul cheltuielii', 'Expense category')}</h3>
              {ocrTools && expense.ocrCandidate?.categorySuggestions?.length > 0 && (
                <div className="receipt-hint">
                  <p>
                    {t(
                      'Categorii sugerate — confirmă alegerea',
                      'Suggested categories — confirm your choice',
                    )}
                  </p>
                  {expense.ocrCandidate.categorySuggestions
                    .filter((s: Any) => options('expenseTypes').some((m: Any) => m.code === s.code))
                    .map((s: Any) => (
                      <button
                        type="button"
                        className="secondary"
                        key={s.code}
                        onClick={() => set('category', s.code)}
                      >
                        {t(s.nameRo, s.nameEn)} · {s.matchedTerms.join(', ')}
                      </button>
                    ))}
                </div>
              )}
              <div className="form-grid">
                <Field name={t('Tip cheltuială', 'Expense category')}
                  note={!d.date ? t('Poți selecta acum; disponibilitatea se verifică la data bonului după completarea ei.', 'Select now; availability is checked against the receipt date once entered.') : undefined}>
                  <NativeSelect
                    data-ocr-field="category"
                    aria-invalid={saveAttempted && missingFields.some(item => item.key === 'category')}
                    required
                    value={d.category}
                    onChange={(e) => set('category', e.target.value)}
                  >
                    <option value="">{t('Selectează', 'Select')}</option>
                    {options('expenseTypes').map((m: Any) => (
                      <option key={m.id} value={m.code}>
                        {label(m)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>


              </div>
            </section>
            {identifiesSupplier && (
              <section className="receipt-section" data-receipt-zone="category" tabIndex={-1}>
                <h3>
                  {t(
                    'Furnizor și identificarea documentului',
                    'Supplier and document details',
                  )}
                </h3>
                <div className="form-grid">
                  <Field name={t('CUI furnizor', 'Supplier VAT ID')} action={statusAction('cui')}>
                    <input
                      data-ocr-field="cui" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'cui')}
                      required
                      value={d.cui || ''}
                      autoComplete="off"
                      onChange={(e) => {
                        const raw = e.target.value;
                        const value = /^R0/i.test(raw.trim()) ? (ocrReceiptCui(raw) ?? raw) : raw;
                        D(old => ({ ...old, cui: value,
                          supplier: receiptCui(old.cui)?.replace(/^RO/, '') === receiptCui(value)?.replace(/^RO/, '') ? old.supplier : '',
                          supplierConfirmed: false }));
                      }}
                    />
                  </Field>

                  <Field name={t('Număr bon / document', 'Receipt / document number')} action={statusAction('invoice')}>
                    <input
                      data-ocr-field="invoice" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'invoice')}
                      required
                      value={d.invoice}
                      onChange={(e) => set('invoice', e.target.value)}
                    />
                  </Field>
                </div>
                <Field name={t('Denumire furnizor', 'Supplier name')}>
                  <input data-ocr-field="supplier" required
                    aria-invalid={saveAttempted && missingFields.some(item => item.key === 'supplier')}
                    value={officialSupplierName || d.supplier || ''}
                    readOnly={!!officialSupplierName}
                    maxLength={256}
                    onChange={e=>set('supplier',e.target.value)}/>
                </Field>
                {looking && !officialSupplierName && <span className="small muted" role="status">{t('Se caută denumirea furnizorului…','Looking up supplier name…')}</span>}
                {!looking && supplierCode && !supplierIsCompany && !officialSupplierName && !d.supplier && <span className="small muted">{t('Denumirea nu a fost găsită. Poți introduce denumirea verificată manual.','Name not found. Enter the manually verified name.')}</span>}
              </section>
            )}
            {finance && !identifiesSupplier && <section className="receipt-section" data-receipt-zone="category" tabIndex={-1}>
              <h3>{t('Furnizor și document', 'Supplier and document')}</h3>
              <div className="form-grid">
                <Field name={t('Denumire furnizor', 'Supplier name')}>
                  <input value={d.supplier || ''} maxLength={256} onChange={e=>set('supplier',e.target.value)}/>
                </Field>
                <Field name={t('Număr bon / document', 'Receipt / document number')}>
                  <input value={d.invoice || ''} maxLength={128} onChange={e=>set('invoice',e.target.value)}/>
                </Field>
              </div>
            </section>}
  </>;
  const proposalHints: Record<string,OcrProposalHint> = {...expense.ocrCandidate?.fields};
  const taxHintKeys=new Set<string>();
  for(const tax of expense.ocrCandidate?.taxes || []){
    const key='taxVat:'+tax.rate;
    if(expense.ocrCandidate?.fields?.[key])continue;
    if(taxHintKeys.has(key)){proposalHints[key]={...proposalHints[key],state:'Ambiguous'};continue;}
    taxHintKeys.add(key);proposalHints[key]={value:tax.vat,page:tax.page,state:tax.state};
  }
  const proposalCurrency=String(d.currency||proposalHints.currency?.value||'');
  const allowBatchProposal=(p:OcrProposal)=>{
    if(expense.manualCountSlot||manualOverrides.includes(p.field))return false;
    if(p.field==='hasCompanyCui')return p.companyPresent&&d.hasCompanyCui===true&&!manualOverrides.includes('country');
    if(p.field==='amount'||p.field.startsWith('taxVat:')){
      if(!/^[A-Z]{3}$/i.test(proposalCurrency))return false;
      if(d.currency&&proposalHints.currency?.value&&!equivalentOcrValue('currency',d.currency,proposalHints.currency.value))return false;
    }
    const actual=p.field.startsWith('taxVat:')?taxes[Number(p.field.slice(7))]?.vat:d[p.field];
    return actual==null||String(actual).trim()===''||equivalentOcrValue(p.field,actual,p.value,proposalCurrency);
  };
  const sourceHighlights = expense.manualCountSlot ? [] : [
    ...Object.values(expense.ocrCandidate?.fields || {}),
    ...(expense.ocrCandidate?.taxes || []),
  ].flatMap((field: any)=>field?.box?[{page:field.page,...field.box}]:[]);
  const fileSection = (
    <section className="receipt-section receipt-evidence-note" data-ui-section="evidence">
      <h3><FileText className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Document justificativ', 'Supporting document')}</h3>
      <p className="receipt-hint">
        {original
          ? t('Acest bon este asociat documentului încărcat. Verifică în previzualizare înainte de salvare.',
              'This receipt is linked to the uploaded document. Verify it in the preview before saving.')
          : t('Încarcă documentul din secțiunea unică de la începutul decontului, apoi asociază-l bonului.',
              'Upload the document in the single upload section at the top of the report, then link it to this receipt.')}
      </p>
    </section>
  );
  const visibleReceiptZones: ReceiptZone[] = ['details','category','description','allocation',
    ...(finance ? ['finance' as const] : []),
    ...(canMapText ? ['ocr' as const] : []),
    ...(original && (canMapText || !expense.manualEntry) ? ['original' as const] : []),
    'save'];
  const navigationIssues = saveAttempted && finalBlocked && !submitting ? receiptZoneIssues(missingFields) : null;
  const jumpReceiptZone = (zone: ReceiptZone) => {
    if(zone==='ocr')openSourceDrawer();
    if(zone==='original')showReceiptSource(false);
    const target = dialogRef.current?.querySelector<HTMLElement>('[data-receipt-zone="'+zone+'"]');
    if (!target) return;
    ActiveReceiptZone(zone);
    if(zone!=='ocr' && zone!=='original') {
      lastFormZone.current=zone;
      lastFormControl.current=null;
    }
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start',behavior:'instant'});
  };
  const returnToNavigator = () => {
    const target=dialogRef.current?.querySelector<HTMLElement>('.lm-receipt-navigator');
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'start',behavior:'instant'});
  };
  const returnToFields = () => {
    if(window.matchMedia('(max-width:980px)').matches)flushSync(()=>SourceExpanded(false));
    const control=lastFormControl.current;
    if(control?.isConnected && formRef.current?.contains(control) && !control.matches(':disabled') && control.getClientRects().length) {
      control.focus({preventScroll:true});
      control.scrollIntoView({block:'center',behavior:'instant'});
      return;
    }
    jumpReceiptZone(visibleReceiptZones.includes(lastFormZone.current)?lastFormZone.current:'details');
  };
  const sourceReturn = <button type="button" className="secondary lm-receipt-back-to-form"
    onClick={returnToFields}>
    <ArrowUpRight size={16} aria-hidden="true"/>{t('Înapoi la câmpuri','Back to fields')}
  </button>;
  return (
    <div className={inline ? 'receipt-workbench-content' : 'modal-overlay'}>
      <section
        data-ui-workflow="receipt"
        data-save-attempted={saveAttempted ? 'true' : undefined}
        className={inline ? 'receipt-modal receipt-modal-inline' : 'modal receipt-modal'}
        ref={dialogRef}
        role={inline ? 'region' : 'dialog'}
        aria-modal={inline ? undefined : true}
        aria-labelledby="expense-title"
        onFocusCapture={event=>{
          const zone=(event.target as HTMLElement).closest<HTMLElement>('[data-receipt-zone]')?.dataset.receiptZone;
          if(zone && receiptZones.includes(zone as ReceiptZone)) {
            ActiveReceiptZone(zone as ReceiptZone);
            if(zone!=='ocr' && zone!=='original' && formRef.current?.contains(event.target as HTMLElement)) {
              lastFormZone.current=zone as ReceiptZone;
              lastFormControl.current=(event.target as HTMLElement).matches('input,select,textarea,button') ? event.target as HTMLElement : null;
            }
          }
        }}
      >
        <div className="section-heading">
          <div>
            <h2 id="expense-title" ref={titleRef} tabIndex={-1}><Receipt className="lm-workflow-heading-icon" size={22} aria-hidden="true" />
              {expense.id
                ? t('Editează bonul / documentul', 'Edit receipt / document')
                : t('Adaugă un bon / document', 'Add receipt / document')}
            </h2>
            {!expense.id && (expense.countedIntake || ocrTools && expense.sourceOriginal?.receiptMode !== 'Single') && expense.receiptCount > 0 && <div className="receipt-detected-summary">
              <strong>{expense.countedIntake ? t('Număr confirmat:', 'Confirmed count:') : t('OCR a detectat', 'OCR detected')} {expense.receiptCount} {expense.receiptCount === 1 ? t('bon', 'receipt') : t('bonuri', 'receipts')}</strong>
              <p className="receipt-position" role="status">
                {t('Bonul', 'Receipt')} {expense.receiptPosition} {t('din', 'of')} {expense.receiptCount}
              </p>
            </div>}
          </div>
          <div className="actions">
            {onEditReportDetails && <button type="button" className="secondary"
              disabled={busy || submitting || ocrSelecting}
              onClick={onEditReportDetails}>{t('Editează datele generale','Edit general details')}</button>}
            {onSeparateReceipts && !expense.countedIntake && !expense.id && canMapText && <button type="button" className="primary"
              disabled={ocrSelecting || busy || submitting || !draftReady}
              onClick={() => void requestClose(onSeparateReceipts)}>
              {t('Selectează manual bonurile', 'Select receipts manually')}
            </button>}
            <button type="button" className="icon" aria-label={t('Închide', 'Close')} disabled={ocrSelecting || busy} onClick={() => void requestClose()}>
              <X />
            </button>
          </div>
        </div>
        {expense.manualCountSlot && <p className="receipt-hint">{ocrTools
          ? t('Textul OCR aparține întregului document. Alege din OCR doar valorile bonului curent sau scrie-le manual. Nu trebuie să delimitezi nimic.', 'OCR text belongs to the whole document. Choose only values for the current receipt, or type them manually. No drawing is required.')
          : t('Verifică bonul curent pe original și completează direct câmpurile. Nu este necesară delimitarea.', 'Check the current receipt against the original and fill the fields directly. No drawing is required.')}</p>}
        {expense.countedIntake && !expense.manualCountSlot && !ocrTools && !expense.id && <p className="receipt-hint">{t('Am completat automat valorile identificate. Verifică-le pe original și corectează direct câmpurile, dacă este nevoie.', 'Recognized values have been filled automatically. Check them against the original and correct the fields directly if needed.')}</p>}
        {ocrTools && !expense.id && Object.values(expense.ocrCandidate?.fields || {}).some((f: any) =>
          f.source === 'ReceiptTextTemplate' || f.source === 'SupplierTextTemplate' || f.source === 'SupplierTemplate') && (
          <p className="receipt-hint" role="status">{t(
            'OCR a folosit poziții și etichete învățate din documente confirmate, inclusiv de la alți furnizori pentru bonurile fiscale. Verifică valorile din documentul actual.',
            'OCR used learned positions and labels from verified documents, including other suppliers for fiscal receipts. Check the values in the current document.')}</p>
        )}
        <ReceiptWorkbenchNavigator t={t} zones={visibleReceiptZones}
          current={visibleReceiptZones.includes(activeReceiptZone)?activeReceiptZone:'details'}
          issues={navigationIssues} onJump={jumpReceiptZone}/>
        <div className={'receipt-editor-layout' + (original && !expense.manualEntry ? ' with-original' : '') + (canMapText ? ' unified-ocr-editor receipt-ocr-refresh' : ' receipt-manual-refresh')}
          role={canMapText ? 'region' : undefined}
          aria-label={canMapText ? t('Completare din text OCR', 'Fill from OCR text') : undefined}>
          {!canMapText && original && !expense.manualEntry && (
            <aside className="receipt-original" data-receipt-zone="original" tabIndex={-1} data-source-expanded={sourceExpanded}>
              <button type="button" className="secondary lm-mobile-source-toggle" aria-expanded={sourceExpanded}
                onClick={()=>SourceExpanded(v=>!v)}>{uiLabel('receiptReview',sourceExpanded?'hideOriginal':'showOriginal',t)}</button>
              <div className="lm-receipt-original-content">
              {sourceReturn}
              <DocumentViewer key={original.url} document={{ ...original, reportId: expense.reportId }} t={t}
                regions={expense.manualCountSlot ? [] : expense.ocrCandidate?.regions || []} isolateReceipt={!expense.manualCountSlot} focus={focusedSource}
                focusPage={focusedPage} focusToken={focusedToken} />
              </div>
            </aside>
          )}
          {canMapText && <aside className={'receipt-source-workspace' + (original ? ' has-original' : '')}
            aria-label={t('Text și document original', 'Text and original document')} data-source-expanded={sourceExpanded}>
            <div className="lm-receipt-source-toolbar">
              <button type="button" className="secondary lm-mobile-source-toggle" aria-expanded={sourceExpanded}
                onClick={()=>{if(sourceExpanded)SourceExpanded(false);else showReceiptSource(!original);}}>
                {uiLabel('receiptReview',sourceExpanded?'hideSource':original?'showOriginal':'extractedText',t)}
              </button>
              {original&&<button type="button" className="secondary lm-source-tab" data-receipt-source-tab="original"
                aria-pressed={!sourceOpen} onClick={()=>showReceiptSource(false)}>{uiLabel('receiptReview','originalTab',t)}</button>}
              <button type="button" className="secondary lm-source-tab" data-receipt-source-tab="text"
                aria-pressed={sourceOpen||!original} onClick={()=>showReceiptSource(true)}>{uiLabel('receiptReview','extractedText',t)}</button>
            </div>
            {original && <div className="receipt-original lm-receipt-source-panel" data-receipt-zone="original" tabIndex={-1} hidden={sourceOpen}>
              {sourceReturn}
              <DocumentViewer key={original.url} document={{ ...original, reportId: expense.reportId }} t={t}
                regions={expense.manualCountSlot ? [] : expense.ocrCandidate?.regions || []} isolateReceipt={!expense.manualCountSlot} focus={focusedSource}
                highlights={sourceHighlights} focusPage={focusedPage} focusToken={focusedToken} />
            </div>}
            <div className="lm-extracted-text-drawer lm-receipt-source-panel" hidden={!!original&&!sourceOpen}>
              <div id="receipt-ocr-text" className="receipt-ocr-workspace" data-receipt-zone="ocr" tabIndex={-1}>
                {sourceReturn}
                <OcrTextPicker
                  endpoint={'/reports/' + expense.reportId + '/documents/' + expense.sourceAttachmentId + '/groups/' + expense.sourceGroupId}
                  t={t} field={activeScanField} selectionToken={scanRequest}
                  finance={finance} financeReason={financeReason} fields={ocrFields} companyCui={companyCui}
                  disabled={busy || !draftReady} onBusyChange={OcrSelecting}
                  getSelectionContext={getSelectionContext} onApplied={applyText} onLineChosen={(page) => { FP(page); FT(n => n + 1); }}
                  proposalHost={proposalHost} proposalHints={proposalHints} isMapped={isMapped} proposalSlots={proposalSlots}
                  proposalCurrency={proposalCurrency} allowBatch={allowBatchProposal} onPreviewField={previewOcrField}
                  sourceOpen={(sourceOpen||!original)&&sourceExpanded}
                />
              </div>
            </div>
          </aside>}
          <form
            id={receiptFormId}
            ref={formRef}
            noValidate
            className={canMapText ? 'receipt-single-form' : undefined}
            onInvalidCapture={(event) => {
              const field = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
              const name = field.labels?.[0]?.textContent?.trim() || field.dataset.ocrField || t('Câmp obligatoriu', 'Required field');
              const reason = field.validity.valueMissing ? t('Câmp obligatoriu necompletat.', 'Required field is empty.') :
                field.validity.badInput ? t('Valoarea nu are formatul cerut.', 'Value has the wrong format.') :
                field.validity.rangeOverflow ? t('Valoarea depășește maximul permis.', 'Value exceeds the allowed maximum.') :
                field.validity.patternMismatch ? t('Verifică formatul indicat lângă câmp.', 'Check the format shown next to the field.') : field.validationMessage;
              NativeError(name + ': ' + reason);
              // checkValidity reports here without a browser tooltip following focus.
            }}
            onChangeCapture={(event) => {
              batchEditEpoch.current++;
              NativeError('');
              modified.current = true;
              OcrVerified(false);
              const key = (event.target as HTMLElement).dataset.ocrField;
              if (key) {
                ManualFields(old => old.includes(key) ? old : [...old, key]);
                const target = key.startsWith('tax:') ? 'taxVat:' + key.slice(4) : key;
                manualEdits.current[target] = (manualEdits.current[target] || 0) + 1;
                ManualOverrides(old => old.includes(target) ? old : [...old, target]);
              }
            }}
            onFocusCapture={(e) => {
              const key = (e.target as HTMLElement).dataset.ocrField;
              if (!key || !expense.ocrCandidate) return;
              // Focusing a manual field also prepares the source pane, without
              // stealing focus or requiring a second copy of the input.
              const target = key.startsWith('tax:') ? 'taxVat:' + key.slice(4) : key;
              if (canMapText && ocrFields.includes(target)) ScanField(target);
              const field = key.startsWith('tax:')
                ? expense.ocrCandidate.taxes?.find(
                    (v: Any) => Number(v.rate) === Number(key.slice(4)),
                  )
                : expense.ocrCandidate.fields?.[key];
              if (field) {
                FP(field.page);
                FS(field.box ? { page: field.page, ...field.box } : null);
                FT((n) => n + 1);
              }
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              const openNext = saveNextRequested.current || (!!expense.autoNextReceipt && !!expense.hasNextReceipt);
              saveNextRequested.current = false;
              SaveAttempted(true);
              NativeError('');
              // The green action is always usable for validation, even when
              // a field is incomplete. Keep the actual write strictly guarded.
              if (finalBlocked || saving.current) {
                if (saving.current && !submitting && !busy)
                  NativeError(t('Se salvează ciorna. Apasă din nou după finalizare.', 'The draft is being saved. Try again when it finishes.'));
                showBlockedReason();
                return;
              }
              if (!e.currentTarget.checkValidity()) {
                showBlockedReason();
                return;
              }
              DraftError('');
              saving.current = true;
              Submitting(true);
              if (draftTimer.current) clearTimeout(draftTimer.current);
              await draftQueue.current.catch(() => {});
              try {
                const savedSnapshot = latestDraft.current;
                await save(
                  {                    ...d,
                    calculateVatBases: true,
                    taxCurrency: d.currency,
                    amount: String(d.amount),
                    documentType: [
                      'Receipt',
                      'Invoice',
                      'InvoiceWithCui',
                      'InvoiceWithoutCui',
                    ].includes(d.documentType)
                      ? d.documentType === 'Receipt'
                        ? 'Receipt'
                        : d.hasCompanyCui
                          ? 'InvoiceWithCui'
                          : 'InvoiceWithoutCui'
                      : d.documentType,
                    hasCompanyCui: domestic ? d.hasCompanyCui : false,
                    cui: identifiesSupplier ? supplierCode : null,
                    supplierVatRegistered: identifiesSupplier ? supplierRegistration : null,
                    supplier: String(officialSupplierName || d.supplier || '').trim(),
                    // Explicit receipt Save confirms the entered CUI; it does not assert registry status.
                    supplierConfirmed: identifiesSupplier,
                    taxes: vat
                      ? d.vatTreatment && d.vatTreatment !== 'STANDARD'
                        ? []
                        : submittedTaxes
                      : [],
                    cardId: d.payment === 'CompanyCard' ? d.cardId : null,
                  },
                  [],
                  openNext,
                  receiptFx,
                );
                if (!expense.id && localDraftScope) {
                  void clearOwnEncryptedDraftIfMatch(localDraftScope, savedSnapshot).catch(() => {});
                }
                if (!expense.id && draftStorageKey && !draftConflicted.current) {
                  try {
                    const cleared = await api('/preferences/' + draftStorageKey, 'PUT',
                      { draftRevision: draftRevision.current });
                    draftRevision.current = Number(cleared.draftRevision || 0);
                  } catch {
                    // Saving the receipt succeeded. Preserve a possibly newer
                    // concurrent draft instead of deleting someone else's work.
                  }
                }
              } catch (error) {
                DraftError((error as Error)?.message || t(
                  'Bonul nu a fost salvat. Datele rămân în formular; reîncearcă.',
                  'Receipt could not be saved. Your values remain on screen; retry.'
                ));
                DraftSaveFailed(true);
                showBlockedReason();
              } finally {
                saving.current = false;
                Submitting(false);
              }
            }}
          >
            {(canMapText||original&&!expense.manualEntry)&&<div className="lm-mobile-form-source">
              <button type="button" className="secondary" onClick={()=>jumpReceiptZone(original?'original':'ocr')}>
                {uiLabel('receiptReview',original?'showOriginal':'extractedText',t)}
              </button>
            </div>}
            {<section className="receipt-classification" data-ui-section="classification" data-receipt-zone="details" tabIndex={-1} aria-label={t('Tipul bonului', 'Receipt classification')}>
              <h3><Receipt className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Datele bonului', 'Receipt details')}</h3>
              {canMapText&&!finance && <p className="small muted">{uiLabel('receiptReview','inlineHint',t)}</p>}
              {receiptIdentity}
              {canMapText && domestic && !classificationReady && proposedCompanyCui != null && (
                <p className="small muted">{String(proposedCompanyCui) === 'true'
                  ? t('OCR: CUI-ul companiei pare prezent. Confirmă pe original.', 'OCR: company VAT ID appears present. Confirm on original.')
                  : t('OCR: CUI-ul companiei nu a fost identificat. Confirmă pe original.', 'OCR: company VAT ID was not detected. Confirm on original.')}</p>
              )}
            </section>}
            {canMapText && <div className="lm-ocr-proposal-host" ref={ProposalHost} />}
            {categorySections}
            {ocrTools && expense.ocrCandidate && !expense.manualCountSlot && !canMapText && (
              <div className={'issue ' + (needsAttention.length ? 'warning' : 'success')}
                role="status" aria-live="polite">
                <strong>{needsAttention.length
                  ? t(needsAttention.length + ' câmpuri necesită atenție înainte de confirmare',
                      needsAttention.length + ' fields need review before confirmation')
                  : t('Câmpurile completate au fost confirmate', 'Completed fields have been confirmed')
                }</strong>
                {needsAttention.length > 0 && !canMapText && (
                  <div className="actions">
                    {needsAttention.map(key => (
                      <button type="button" key={key} className="text-button"
                        onClick={() => focusOcrField(key)}>
                        {ocrFieldLabel(key, t)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {ocrTools && expense.ocrCandidate && !expense.manualCountSlot && !canMapText && (
              <details className="receipt-ocr-review" aria-label={t('Propuneri OCR', 'OCR suggestions')}>
                <summary>{t('Propuneri OCR', 'OCR suggestions')}</summary>
                <p className="small muted">{t('Selectează o propunere pentru a ajunge la câmp.', 'Choose a suggestion to jump to its field.')}</p>
                {(ocrShortcuts.length > 0 || ocrTaxShortcuts.length > 0) && (
                  <div className="ocr-shortcuts">
                    {ocrShortcuts.map(({ key, value }) => (
                      <button
                        key={key}
                        type="button"
                        className="ocr-shortcut"
                        onClick={() => focusOcrField(key)}
                      >
                        <span>{ocrFieldLabel(key, t)}</span>
                        <strong>{String(value)}</strong>
                      </button>
                    ))}
                    {ocrTaxShortcuts.map((tax: Any, i: number) => (
                      <button
                        key={tax.rate + '-' + i}
                        type="button"
                        className="ocr-shortcut"
                        onClick={() => focusOcrField('tax:' + tax.rate)}
                      >
                        <span>{t('TVA', 'VAT')} {tax.rate}%</span>
                        <strong>{tax.vat}</strong>
                      </button>
                    ))}
                  </div>
                )}
                </details>
            )}
            {draftStatus && (
              <p className="small muted" role="status">
                {draftStatus}
              </p>
            )}
            {localBackupError && (
              <p className="issue warning" role="alert">{localBackupError}</p>
            )}
            {encryptedBackups.length > 0 && (
              <section className="issue warning receipt-encrypted-recovery"
                aria-label={t('Recuperare criptată locală', 'Encrypted local recovery')}>
                <h4>{t('Ciorne locale recuperabile', 'Recoverable local drafts')}</h4>
                <p>{t(
                  'După o închidere neașteptată poți restaura copia locală criptată. Nu înlocuim automat ciorna de pe server; copiile nu se sincronizează între dispozitive.',
                  'After an unexpected close, recover a local encrypted draft. The server draft is never replaced automatically; copies do not synchronize across devices.'
                )}</p>
                {encryptedBackups.slice(0, 8).map((backup: Any) => (
                  <div className="simple-row" key={backup.id}>
                    <span>{displayDateTime(backup.updatedAt,t)}
                      {' · '}{backup.ownTab ? t('Fila curentă', 'Current tab')
                        : t('Altă filă sau sesiune', 'Another tab/session')}</span>
                    <button type="button" className="secondary"
                      onClick={() => {
                        if (expense.sourceGroupId
                          && backup.snapshot.sourceVersion !== expense.ocrVersion) {
                          DraftError(t('Copia locală aparține altei versiuni OCR; compară manual.',
                            'Backup belongs to a different OCR revision; compare manually.'));
                          return;
                        }
                        if (modified.current && !window.confirm(t(
                          'Înlocuiești valorile din formularul curent cu această copie?',
                          'Replace current form values with this local backup?'
                        ))) return;
                        D((old: Any) => ({ ...old, ...backup.snapshot.data }));
                        Taxes(backup.snapshot.taxes || taxes);
                        modified.current = true;
                        DS(t('Copia locală a fost încărcată pentru revizuire; verifică înainte de salvare.',
                          'Local backup loaded for review; verify before saving.'));
                      }}>
                      {t('Revizuiește copia', 'Review local backup')}
                    </button>
                    <button type="button" className="text-button"
                      onClick={() => void discardEncryptedDraft(backup.id).then(() =>
                        EncryptedBackups((current: Any[]) => current.filter(b => b.id !== backup.id)))
                        .catch(() => LocalBackupError(t(
                          'Nu s-a putut șterge copia locală.', 'Could not discard encrypted backup.')))}>
                      {t('Șterge copia', 'Discard backup')}
                    </button>
                    <details>
                      <summary>{t('Compară valorile locale', 'Inspect local values')}</summary>
                      <Textarea readOnly rows={5}
                        value={JSON.stringify(backup.snapshot, null, 2)}/>
                    </details>
                  </div>
                ))}
              </section>
            )}
            {draftSaveFailed && !draftConflicted.current && (
              <button type="button" className="secondary" onClick={() =>
                void persistDraft().catch(() => {})}>
                {t('Reîncearcă salvarea ciornei', 'Retry saving draft')}
              </button>
            )}
            {draftConflicted.current && (
              <section className="issue blocking" role="alert">
                <h4>{t('Conflict între două file', 'Conflict between tabs')}</h4>
                <p>{t('Nu suprascriem ciorna de pe server. Datele tale locale rămân în formular; compară și copiază înainte de reîncărcare.',
                  'We will not overwrite the server draft. Your local edits remain in the form; compare and copy before reloading.')}</p>
                <details>
                  <summary>{t('Compară versiunile ciornei', 'Compare draft versions')}</summary>
                  <label>{t('Modificările din această filă', 'Local changes')}
                    <Textarea readOnly rows={6} value={JSON.stringify(latestDraft.current, null, 2)}/>
                  </label>
                  {draftConflictServer && <label>{t('Ciorna de pe server', 'Server draft')}
                    <Textarea readOnly rows={6} value={JSON.stringify(draftConflictServer, null, 2)}/>
                  </label>}
                </details>
              </section>
            )}
            {instantVat.expected !== null && compare(instantVat.expected, '0') < 0 && (
              <p className="issue warning">
                {t(
                  'Sumă negativă: verifică documentul și sensul operațiunii. Finance va primi aceeași avertizare.',
                  'Negative amount: check evidence and transaction direction. Finance will receive the same warning.',
                )}
              </p>
            )}
            {!canMapText && fileSection}
            <section className="receipt-section receipt-basic-fields" data-ui-section="amounts" data-receipt-zone="details" tabIndex={-1}>
              <h3><WalletCards className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Data, moneda și totalul', 'Date, currency and total')}</h3>
                <Field name={t('Data bonului / documentului', 'Receipt / document date')} action={statusAction('date')}>
                  <Input
                    data-ocr-field="date" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'date')}
                    required
                    type="date"
                    max={new Date().toISOString().slice(0, 10)}
                    value={d.date}
                    onChange={(e) => {
                      const date = e.target.value;
                      D(old => ({...old, date, supplierConfirmed: old.date === date ? old.supplierConfirmed : false}));
                    }}
                  />
                </Field>
              <div className="form-grid">
                <Field name={t('Moneda bonului', 'Receipt currency')} action={statusAction('currency')}>
                  <CurrencyPicker data-ocr-field="currency" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'currency')}
                    required value={d.currency || ''} codes={manualCurrencies} t={t} onValueChange={setManualCurrency}/>
                </Field>
                <Field
                  name={t('Total bon în moneda documentului', 'Receipt total in document currency')} action={statusAction('amount')}
                >
                  <NumericInput
                    data-ocr-field="amount" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'amount')}
                    required
                    step="any"
                    value={d.amount || ''}
                    onChange={(e) => set('amount', e.target.value)}
                  />
                </Field>
              </div>
            </section>
            {finance && d.currency && d.currency !== 'RON' && <section data-ui-section="fx" className="receipt-section finance-receipt-fx" data-receipt-zone="finance" tabIndex={-1} aria-label={t('Curs valutar bon','Receipt exchange rate')}>
              <h3>{t('Curs valutar / sumă finală RON','Exchange rate / final RON amount')}</h3>
              <p>{t('Estimare RON','RON estimate')}: <strong>{expense.estimatedRon ?? '—'}</strong>
                {' · '}{t('Ultima sumă Finance','Last Finance amount')}: <strong>{expense.financeRon ?? '—'}</strong></p>
              <div className="form-grid">
                <Field name={t('Ajustare FX','FX adjustment')}>
                  <NativeSelect value={financeFxMode} onChange={e=>{FinanceFxMode(e.target.value as 'none'|'rate'|'ron');FinanceFxValue('');}}>
                    <option value="none">{t('Nu stabilesc acum o valoare nouă','Do not set a new amount now')}</option>
                    <option value="rate">{t('Curs RON pentru 1 unitate de valută','RON rate per currency unit')}</option>
                    <option value="ron">{t('Sumă finală în RON','Final amount in RON')}</option>
                  </NativeSelect>
                </Field>
                {financeFxMode !== 'none' && <Field name={financeFxMode==='rate'?t('Curs FX nou','New FX rate'):t('Sumă finală RON','Final RON amount')}>
                  <NumericInput data-ocr-field="financeFx" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'financeFx')} required step="any"
                    value={financeFxValue} onChange={e=>FinanceFxValue(e.target.value)} />
                </Field>}
              </div>
              <p className="small">{t('Dacă modifici bonul fără un curs nou, reconfirmă suma RON.',
                'If you change the receipt without a new FX value, reconfirm the RON amount.')}</p>
            </section>}
            <section className="receipt-section" data-receipt-zone="description" tabIndex={-1}>
              <h3><WalletCards className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{vat ? t('Descriere și TVA', 'Description and VAT') : t('Descriere', 'Description')}</h3>
              <Field name={t('Descriere / justificare', 'Description / business justification')}>
                <Textarea
                  data-ocr-field="description"
                  aria-invalid={saveAttempted && missingFields.some(item => item.key === 'description')}
                  required
                  maxLength={1000}
                  value={d.description}
                  onChange={(e) => set('description', e.target.value)}
                />
              </Field>
              {ocrTools && expense.ocrCandidate?.fields?.description?.value && !d.description && (
                <div className="receipt-hint">
                  <p>{t('Text identificat pe document (verifică dacă justifică cheltuiala):', 'Text detected on the document (check whether it justifies the expense):')} {expense.ocrCandidate.fields.description.value}</p>
                  <button type="button" className="secondary" disabled={busy || ocrSelecting}
                    onClick={() => set('description', String(expense.ocrCandidate.fields.description.value))}>
                    {t('Folosește ca descriere', 'Use as description')}
                  </button>
                </div>
              )}

              {vat && (
                <section className="receipt-section">
                  <Field
                    name={t('Tratament TVA document', 'Document VAT treatment')}
                    note={t(
                      'Tratamentele speciale necesită o politică aprobată Finance.',
                      'Special treatments require an approved Finance policy.',
                    )}
                  >
                    <NativeSelect
                      value={d.vatTreatment || 'STANDARD'}
                      onChange={(e) => set('vatTreatment', e.target.value)}
                    >
                      {[
                        ['STANDARD', t('TVA pe cote', 'VAT by rate')],
                        ['EXEMPT', t('Scutit', 'Exempt')],
                        ['OUTSIDE_SCOPE', t('În afara sferei', 'Outside scope')],
                        ['NOT_PRESENT', t('TVA neprezentat', 'VAT not present')],
                        ['UNKNOWN', t('Necunoscut — de verificat', 'Unknown — review needed')],
                      ].map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  {d.vatTreatment && d.vatTreatment !== 'STANDARD' && (
                    <>
                      <Field name={t('Justificare tratament TVA', 'VAT treatment explanation')}>
                        <Textarea
                          data-ocr-field="vatExplanation" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'vatExplanation')}
                          required
                          value={d.vatExplanation || ''}
                          onChange={(e) => set('vatExplanation', e.target.value)}
                        />
                      </Field>
                      {finance && visibleVatIssues.map((issue: Any, i: number) => (
                        <p className={'issue ' + (issue.blocking ? 'blocking' : 'warning')} key={i}>
                          {t(issue.ro, issue.en)}
                        </p>
                      ))}
                    </>
                  )}
                </section>
              )}
              {vat && (!d.vatTreatment || d.vatTreatment === 'STANDARD') && (
                <div className="vat-breakdown">
                  <h3>
                    {t(
                      'TVA plătit pe cote — baze calculate automat', 'Paid VAT by rate — automatically calculated bases',
                    )}
                  </h3>
                  <p>
                    {t(
                      'Introdu TVA-ul plătit; baza se calculează automat.', 'Enter paid VAT; bases are calculated automatically.',
                    )}
                  </p>
                  <p className="small muted">
                    {t('Baza și TVA sunt în moneda documentului: ', 'Tax base and paid VAT use the document currency: ')}
                    <strong>{d.currency}</strong>.
                  </p>

                  <label className="confirmation vat-zero"><input type="checkbox" checked={zeroRated} onChange={e => updateTax(0, 'zeroRated', e.target.checked)} /> {t('Bonul conține poziții la 0% TVA','Receipt contains zero-rated items')}</label>
                  {taxRows.map((row) => (
                    <div key={row.pct} className="vat-grid">
                      <strong className="vat-rate">{row.pct}%</strong>
                      <Field name={t('Bază ' + row.pct + '%', 'Base ' + row.pct + '%')}>
                        <input type="text" readOnly value={baseFor(row) ?? '—'} />
                      </Field>
                      <Field name={t('TVA ' + row.pct + '%', 'VAT ' + row.pct + '%')}
                        action={row.pct === 0 ? null : scanAction('taxVat:' + row.pct)}>
                        <NumericInput
                          data-ocr-field={'tax:' + row.pct} aria-invalid={saveAttempted && missingFields.some(item => item.key === 'tax:' + row.pct)} step="any" required readOnly={row.pct === 0}
                          value={row.vat}
                          onChange={(e) => updateTax(row.pct, 'vat', e.target.value)}
                        />
                      </Field>
                      <span className="vat-row-total"><small>{t('Total cotă', 'Rate total')}</small>
                        {displayVatMoney(totalFor(row))}
                      </span>
                      {ocrTools && expense.ocrCandidate?.taxes?.some((tax: Any) => Number(tax.rate) === row.pct) && (
                        <small className="vat-row-note">{t('TVA propus de OCR — verifică pe bon.', 'OCR VAT suggestion — check the receipt.')}</small>
                      )}
                      {finance && vatDateReady && used.some(tax => tax.pct === row.pct) && rates(row.pct).length > 1 && (
                        <Field name={t('Mapare TVA pentru cotă ' + row.pct + '%',
                          'VAT mapping for rate ' + row.pct + '%')}
                          note={t('Alege maparea contabilă înainte de finalizarea Finance.',
                                  'Select the accounting mapping before completing Finance review.')}>
                          <NativeSelect value={row.rateId || ''}
                            onChange={(e) => updateTax(row.pct, 'rateId', e.target.value)}>
                            <option value="">{t('Alege maparea activă', 'Choose active mapping')}</option>
                            {rates(row.pct).map((m: Any) => (
                              <option key={m.id} value={m.id}>{m.code} · {t(m.nameRo, m.nameEn)}</option>
                            ))}
                          </NativeSelect>
                        </Field>
                      )}
                      {finance && vatDateReady && !row.rateId &&
                        used.some(tax => tax.pct === row.pct) && (
                          <p className="vat-mapping issue blocking">
                            {t(
                              'TVA ' + row.pct + '%: lipsește maparea contabilă valabilă la data bonului. Rezolvă înainte de finalizarea Finance.',
                              'VAT ' + row.pct + '%: an effective accounting mapping is missing. Resolve before completing Finance review.',
                            )}
                          </p>
                        )}
                    </div>
                  ))}
                  <div
                    className={'vat-reconstruction ' + (validationCurrent ? (!taxError ? 'valid' : saveAttempted || finance ? 'invalid' : 'pending') :
                      (saveAttempted || finance) && (instantVat.zeroInvalid || arithmeticError) ? 'invalid' : 'pending')}
                    role="status"
                  >
                    <span>
                      {t('Total recompus', 'Reconstructed total')}:{' '}
                      <small className="receipt-provenance status-calculated">{validationCurrent
                        ? t('Verificat', 'Validated') : t('Calcul estimativ', 'Provisional')}</small>{' '}
                      <strong>
                        {displayVatMoney(reconstructed)}
                      </strong>
                    </span>
                    <span>
                      {t('Total bon', 'Receipt total')}:{' '}
                      <strong>
                        {displayVatMoney(expected)}
                      </strong>
                    </span>
                    <span>
                      {t('Diferență', 'Difference')}:{' '}
                      <strong>{displayVatMoney(difference)}</strong>
                    </span>
                  </div>


                  {finance && vatCheckError && (
                    <p className="issue blocking" role="alert">
                      {vatCheckError}{' '}
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => VatRetry((n) => n + 1)}
                      >
                        {t('Reîncearcă', 'Retry')}
                      </button>
                    </p>
                  )}
                  {finance && validationCurrent &&
                    visibleVatIssues.filter(issue => issue.code !== 'vat_mapping').map((issue: Any, index: number) => (
                      <p
                        key={index}
                        className={'issue ' + (issue.blocking ? 'blocking' : 'warning')}
                        role="alert"
                      >
                        {t(issue.ro, issue.en)}
                      </p>
                    ))}

                </div>
              )}
            </section>
            <section className="receipt-section" data-receipt-zone="allocation" tabIndex={-1}>
              <h3><Building2 className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Alocare contabilă', 'Accounting allocation')}</h3>
              <div className="form-grid">
                {reportPayment ? null : (
                  <>
                    <Field name={t('Metoda de plată', 'Payment method')}>
                      <NativeSelect
                        disabled={!!reportPayment}
                        value={d.payment}
                        onChange={(e) => set('payment', e.target.value)}
                      >
                        <option value="Personal">{t('Plată personală', 'Personal payment')}</option>
                        <option value="CompanyCard">{t('Card companie', 'Company card')}</option>
                      </NativeSelect>
                    </Field>
                    {d.payment === 'CompanyCard' && (
                      <Field name={t('Card utilizat', 'Company card used')}>
                        <NativeSelect
                          data-ocr-field="cardId" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'cardId')}
                          required
                          value={d.cardId || ''}
                          onChange={(e) => set('cardId', e.target.value)}
                        >
                          <option value="">{t('Selectează', 'Select')}</option>
                          {options('cards').map((m: Any) => (
                            <option key={m.id} value={m.id}>
                              {label(m)}
                            </option>
                          ))}
                        </NativeSelect>
                      </Field>
                    )}
                  </>
                )}
                <Field name={t('Centru de cost al bonului', 'Receipt cost centre')}
                  action={statusAction('costCenter')}
                  note={!d.date
                    ? t('Poți selecta acum; disponibilitatea se verifică la data bonului. Modificarea afectează doar acest bon.', 'Select now; availability is checked on the receipt date. Changes affect this receipt only.')
                    : t('Modificarea afectează doar acest bon.', 'Changes affect this receipt only.')}>
                    <NativeSelect
                      data-ocr-field="costCenter"
                      aria-invalid={saveAttempted && missingFields.some(item => item.key === 'costCenter')}
                      required
                      value={d.costCenter}
                      onChange={(e) => set('costCenter', e.target.value)}
                    >
                      <option value="">{t('Selectează', 'Select')}</option>
                      {options('costCenters').map((m: Any) => (
                        <option key={m.id} value={m.code}>
                          {label(m)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>

                {states.project !== 'NOT_APPLICABLE' && (
                  <Field
                    action={statusAction('project')}
                    name={
                      states.project === 'REQUIRED'
                        ? t('Proiect (obligatoriu)', 'Project (required)')
                        : t('Proiect (opțional)', 'Project (optional)')
                    }
                  >
                    <NativeSelect
                      data-ocr-field="project" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'project')}
                      required={states.project === 'REQUIRED'}
                      value={d.project || ''}
                      onChange={(e) => set('project', e.target.value)}
                    >
                      <option value="">{t('Fără proiect', 'No project')}</option>
                      {options('projects').map((m: Any) => (
                        <option key={m.id} value={m.code}>
                          {label(m)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
              </div>
            </section>
            {finance && (
              <section className="receipt-section" data-receipt-zone="finance" tabIndex={-1}>
                <h3>
                  {t(
                    'Mapare contabilă Finance (opțional)',
                    'Finance accounting override (optional)',
                  )}
                </h3>
                <label>
                  <input
                    type="checkbox"
                    checked={!!d.accounting}
                    onChange={(e) =>
                      set(
                        'accounting',
                        e.target.checked
                          ? { mainAccount: '', localAccount: '', subAccount: '' }
                          : null,
                      )
                    }
                  />
                  {t(
                    'Conturi contabile personalizate',
                    'Custom accounting accounts',
                  )}
                </label>
                {d.accounting && (
                  <div className="form-grid">
                    {['mainAccount', 'localAccount', 'subAccount'].map((key) => (
                      <Field
                        key={key}
                        name={t(
                          (
                            {
                              mainAccount: 'Cont GL',
                              localAccount: 'Cont local',
                              subAccount: 'Subcont',
                            } as Any
                          )[key],
                          key,
                        )}
                      >
                        <input
                          data-ocr-field={'accounting:' + key} aria-invalid={saveAttempted && missingFields.some(item => item.key === 'accounting:' + key)}
                          required={key !== 'subAccount'}
                          value={d.accounting[key]}
                          onChange={(e) =>
                            set('accounting', { ...d.accounting, [key]: e.target.value })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                )}
              </section>
            )}
            {finance && expense.ocrCandidate && (
              <label className="confirmation" data-receipt-zone="finance">
                <input data-ocr-field="ocrVerified" aria-invalid={saveAttempted && missingFields.some(item => item.key === 'ocrVerified')} type="checkbox" required checked={ocrVerified}
                  onChange={(event) => OcrVerified(event.target.checked)} />
                {t(
                  expense.manualCountSlot ? 'Am verificat valorile și TVA-ul pe documentul original.' : 'Am verificat gruparea paginilor, valorile și TVA-ul pe documentul original.',
                  expense.manualCountSlot ? 'I verified the values and VAT against the original document.' : 'I verified the page grouping, values and VAT against the original document.',
                )}
              </label>
            )}
            <div className="modal-footer receipt-save-footer" data-receipt-zone="save" tabIndex={-1}>
              <section ref={nextStepRef} id={footerStatusId} tabIndex={-1} data-ui-section="next-step"
                data-save-ready={!finalBlocked && !draftError && !nativeError}
                className="receipt-save-status receipt-next-step needs-attention"
                aria-label={t('Următorul pas', 'Next step')} hidden={!showSaveFeedback}>
                <h3><ShieldCheck size={18} aria-hidden="true"/>{missingFields.length && saveAttempted
                  ? t('De completat înainte de salvare', 'Complete before saving')
                  : t('Verifică înainte de salvare', 'Check before saving')}</h3>
                {saveAttempted && (finalBlocked || nativeError || draftError) && !submitting && <p role="alert">
                  {t('Bonul nu a fost salvat.', 'Receipt was not saved.')}</p>}
                {saveAttempted && missingFields.length > 0 && <ul>
                  {missingFields.map((item, index) => <li key={item.key + ':' + index}><button type="button" className="text-button"
                    onClick={() => focusOcrField(item.key)}>{item.label}</button></li>)}
                </ul>}
                {saveAttempted && !submitting && waiting.map((message, i) => <p role="status" key={i}>{message}</p>)}
                {saveAttempted && finalBlocked && !missingFields.length && !waiting.length && !nativeError && !draftError && <p role="status">
                  {t('Validarea nu este încă finalizată. Verifică valorile și reîncearcă.', 'Validation is not complete. Check the values and retry.')}</p>}
                {nativeError && <p className="error" role="alert">{nativeError}</p>}
                {draftError && <p className="error" role="alert">{draftError}</p>}
                {saveAttempted && !finance && vatCheckError && <button type="button" className="secondary"
                  onClick={() => VatRetry(n => n + 1)}>{t('Reîncearcă verificarea TVA', 'Retry VAT validation')}</button>}

              </section>
              {!saveDraft && !expense.id && draftStorageKey && (
                <button type="button" className="secondary" disabled={busy || ocrSelecting || !draftReady}
                  onClick={async () => {
                    if (saving.current) return;
                    DraftError('');
                    saving.current = true;
                    if (draftTimer.current) clearTimeout(draftTimer.current);
                    try { await persistDraft(); onClose(); }
                    catch (e) { DraftError((e as Error).message); }
                    finally { saving.current = false; }
                  }}>{t('Salvează ciorna', 'Save draft')}</button>
              )}
              {saveDraft && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || ocrSelecting || !draftReady || !financeReasonReady}
                  onClick={async () => {
                    if (ocrSelecting || saving.current || busy || !draftReady || !financeReasonReady) return;
                    DraftError('');
                    saving.current = true;
                    if (draftTimer.current) clearTimeout(draftTimer.current);
                    await draftQueue.current.catch(() => {});
                    try {
                      if (String(d.amount ?? '').trim() && numericTextError(d.amount,{step:'any'}) !== null)
                        throw new Error(t('Totalul bonului trebuie să fie un număr cu punct pentru zecimale.','Receipt total must be a number using a decimal point.'));
                      await saveDraft({
                        ...d,
                        amount: String(d.amount ?? '').trim() || '0',
                        cardId: d.payment === 'CompanyCard' ? d.cardId || null : null,
                        taxCurrency: d.currency,
                        calculateVatBases: true,
                        cui: identifiesSupplier ? d.cui || null : null,
                        supplierVatRegistered: identifiesSupplier ? supplierRegistration : null,
                        taxes: vat && (!d.vatTreatment || d.vatTreatment === 'STANDARD')
                          ? draftVatRows(submittedTaxes, baseFor) : [],
                      });
                    } catch (e) {
                      DraftError((e as Error).message);
                    } finally {
                      saving.current = false;
                    }
                  }}
                >
                  {t('Salvează ciorna', 'Save draft')}
                </button>
              )}
              <button type="button" className="secondary" disabled={ocrSelecting || busy || submitting || (!!onDiscard && !draftReady)} onClick={discardReceipt}>
                {t('Anulează', 'Cancel')}
              </button>
              <button
                className="primary"
                type="submit"
                onClick={() => { saveNextRequested.current = false; }}
                disabled={submitting}
                aria-describedby={showSaveFeedback ? footerStatusId : undefined}
              >
                {submitting ? t('Se salvează…', 'Saving…') : t('Salvează bonul', 'Save receipt')}
              </button>
              {!expense.id && expense.hasNextReceipt && <button
                type="submit" className="secondary"
                onClick={() => { saveNextRequested.current = true; }}
                disabled={submitting}
                aria-describedby={showSaveFeedback ? footerStatusId : undefined}
              >{t('Salvează și următorul', 'Save and next')}</button>}
            </div>
            <button type="button" className="lm-receipt-return-nav text-button" onClick={returnToNavigator}>
              <ArrowUp size={16} aria-hidden="true"/>{t('Înapoi la navigare','Back to navigation')}
            </button>
          </form>

        </div>
      </section>
    </div>
  );
}
