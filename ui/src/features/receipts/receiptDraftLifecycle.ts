import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { api } from '../../api';
import { ocrReceiptCui } from '../../ocrCorrection.mjs';
import { stageEncryptedDraft, recoverEncryptedDrafts, clearOwnEncryptedDraftIfMatch } from '../../encryptedDraft.mjs';

type Any = Record<string, any>;
type Setter<T> = Dispatch<SetStateAction<T>>;
type Snapshot = { data: Any; taxes: Any; sourceVersion?: number };
type Dependencies = {
  expense: Any;
  localDraftScope?: string | null;
  draftStorageKey?: string | null;
  d: Any;
  taxes: Any;
  draftReady: boolean;
  modified: RefObject<boolean>;
  latestDraft: RefObject<Snapshot>;
  lastSaved: RefObject<string>;
  draftQueue: RefObject<Promise<any>>;
  draftRevision: RefObject<number>;
  draftConflicted: RefObject<boolean>;
  EncryptedBackups: Setter<Any[]>;
  LocalBackupError: Setter<string>;
  DraftSaveFailed: Setter<boolean>;
  DS: Setter<string>;
  DraftConflictServer: Setter<Any | null>;
  t: (ro: string, en: string) => string;
  D: Setter<Any>;
  Taxes: Setter<Any>;
  DR: Setter<boolean>;
  saving: RefObject<boolean>;
  persistDraft: () => Promise<any>;
  draftTimer: RefObject<ReturnType<typeof setTimeout> | null>;
  busy: boolean;
  ocrSelecting: boolean;
  DraftError: Setter<string>;
  Submitting: Setter<boolean>;
  onDiscard?: (() => void | Promise<unknown>) | null;
  onClose: () => void;
  requestCloseRef: RefObject<() => void>;
};

// The caller keeps state/ref ownership and invokes these at their original
// positions, preserving the order of effects around the dialog focus effect.
type DraftWriteArgs = Pick<Dependencies,
  'expense' | 'localDraftScope' | 'draftStorageKey' | 'd' | 'taxes' | 'draftReady' |
  'modified' | 'latestDraft' | 'lastSaved' | 'draftQueue' | 'draftRevision' | 'draftConflicted' |
  'EncryptedBackups' | 'LocalBackupError' | 'DraftSaveFailed' | 'DS' | 'DraftConflictServer' | 't'>;
export function useReceiptDraftWrites({
  expense, localDraftScope, draftStorageKey, d, taxes, draftReady,
  modified, latestDraft, lastSaved, draftQueue, draftRevision, draftConflicted,
  EncryptedBackups, LocalBackupError, DraftSaveFailed, DS, DraftConflictServer, t,
}: DraftWriteArgs) {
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
  return persistDraft;
}

type DraftRestoreArgs = Pick<Dependencies,
  'expense' | 'draftStorageKey' | 'd' | 'taxes' | 'draftReady' | 'modified' |
  'D' | 'Taxes' | 'DS' | 'lastSaved' | 'draftRevision' | 'DR' |
  'saving' | 'draftConflicted' | 'latestDraft' | 'persistDraft' | 'draftTimer' | 't'>;
export function useReceiptDraftRestore({
  expense, draftStorageKey, d, taxes, draftReady, modified,
  D, Taxes, DS, lastSaved, draftRevision, DR,
  saving, draftConflicted, latestDraft, persistDraft, draftTimer, t,
}: DraftRestoreArgs) {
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
}

type DraftExitArgs = Pick<Dependencies,
  'expense' | 'draftStorageKey' | 'localDraftScope' | 'draftReady' | 'busy' | 'ocrSelecting' |
  'saving' | 'modified' | 'draftConflicted' | 'DraftError' | 'draftTimer' | 'draftQueue' |
  'persistDraft' | 'latestDraft' | 'draftRevision' | 'Submitting' | 'onDiscard' | 'onClose' |
  'requestCloseRef' | 't'>;
export function createReceiptDraftExitHandlers({
  expense, draftStorageKey, localDraftScope, draftReady, busy, ocrSelecting,
  saving, modified, draftConflicted, DraftError, draftTimer, draftQueue,
  persistDraft, latestDraft, draftRevision, Submitting, onDiscard, onClose,
  requestCloseRef, t,
}: DraftExitArgs) {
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
  return { requestClose, discardReceipt };
}

