import type { ComponentProps, Dispatch, ReactNode, SetStateAction } from 'react';
import DocumentViewer from '../../DocumentViewer';
import OcrTextPicker from '../../OcrTextPicker';
import { uiLabel } from '../../i18n.mjs';

type PickerProps = ComponentProps<typeof OcrTextPicker>;
type ViewerProps = ComponentProps<typeof DocumentViewer>;
type Props = {
  canMapText: boolean;
  original: any;
  expense: Record<string, any>;
  sourceExpanded: boolean;
  SourceExpanded: Dispatch<SetStateAction<boolean>>;
  sourceReturn: ReactNode;
  t: PickerProps['t'];
  focusedSource: ViewerProps['focus'];
  focusedPage: number;
  focusedToken: number;
  sourceOpen: boolean;
  showReceiptSource: (text: boolean) => void;
  sourceHighlights: NonNullable<ViewerProps['highlights']>;
  activeScanField: PickerProps['field'];
  scanRequest: PickerProps['selectionToken'];
  finance: PickerProps['finance'];
  financeReason: string;
  ocrFields: PickerProps['fields'];
  companyCui: string;
  busy: boolean;
  draftReady: boolean;
  OcrSelecting: NonNullable<PickerProps['onBusyChange']>;
  getSelectionContext: PickerProps['getSelectionContext'];
  applyText: PickerProps['onApplied'];
  FP: (page: number) => void;
  FT: Dispatch<SetStateAction<number>>;
  proposalHost: PickerProps['proposalHost'];
  proposalHints: PickerProps['proposalHints'];
  isMapped: NonNullable<PickerProps['isMapped']>;
  proposalSlots: PickerProps['proposalSlots'];
  proposalCurrency: string;
  allowBatchProposal: NonNullable<PickerProps['allowBatch']>;
  previewOcrField: NonNullable<PickerProps['onPreviewField']>;
};

/** Presentation only: source controls and the existing viewer/picker.
 * ReceiptModal still owns state, focus, selection, draft and save handlers.
 */
export default function ReceiptSourcePanel({
  canMapText, original, expense, sourceExpanded, SourceExpanded, sourceReturn, t,
  focusedSource, focusedPage, focusedToken, sourceOpen, showReceiptSource, sourceHighlights, activeScanField,
  scanRequest, finance, financeReason, ocrFields, companyCui, busy, draftReady, OcrSelecting,
  getSelectionContext, applyText, FP, FT, proposalHost, proposalHints,
  isMapped, proposalSlots, proposalCurrency, allowBatchProposal, previewOcrField,
}: Props) {
  return (<>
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
  </>);
}
