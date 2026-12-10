import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowUpRight, Bell, Check, CheckCheck, RefreshCw, X } from 'lucide-react';

export type InboxNotice = {
  id: string; reportId?: string; event: string; read: boolean; at: string;
  reportNumber?: string; reportPurpose?: string; employeeName?: string; reportState?: string;
};
type Props = {
  notices: InboxNotice[];
  t: (ro: string, en: string) => string;
  lang: string; stale: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  close: (restoreFocus?: boolean) => void;
  eventTitle: (event: string) => string;
  stateLabel: (state: string) => string;
  read: (id?: string) => Promise<void>;
  refresh: () => Promise<void>;
  open: (n: InboxNotice) => Promise<void>;
};

export function NotificationCenter({ notices, t, lang, stale, trigger, close, eventTitle, stateLabel, read, refresh, open }: Props) {
  const [filter, Filter] = useState<'all' | 'unread'>('all');
  const [pending, Pending] = useState(false);
  const [error, ErrorMessage] = useState('');
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    closeButton.current?.focus({preventScroll: true});
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(true); }
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target))
        closeRef.current(false);
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside);
    };
  }, [trigger]);

  const unread = notices.filter(n => !n.read).length;
  const shown = filter === 'unread' ? notices.filter(n => !n.read) : notices;
  const perform = async (work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    Pending(true); ErrorMessage('');
    try { await work(); }
    catch (e) { ErrorMessage(e instanceof Error ? e.message : t('Operațiunea a eșuat.', 'The operation failed.')); }
    finally { inFlight.current = false; Pending(false); }
  };
  const title = (event: string) => ({
    Submitted: t('Decont nou de aprobat','New report to approve'),
    ReapprovalRequired: t('Revizie nouă de aprobat','New revision to approve'),
    approve: t('Decontul tău a fost aprobat','Your report was approved'),
    PartialApproval: t('Decont aprobat parțial','Report partially approved'),
    reject: t('Decontul tău a fost respins','Your report was rejected'),
    Returned: t('Decont returnat pentru corecții','Report returned for correction'),
  } as Record<string,string>)[event.split(':')[0]] || eventTitle(event);

  return <section ref={panel} id="notification-list" className="notifications panel notification-center"
    aria-label={t('Notificări', 'Notifications')}>
    <div className="section-heading">
      <div><h3>{t('Notificări','Notifications')}</h3>
        <p className="small muted" role="status">{unread} {t('necitite','unread')}</p></div>
      <button ref={closeButton} type="button" className="icon" aria-label={t('Închide notificările','Close notifications')} onClick={()=>close(true)}><X size={18}/></button>
    </div>
    <div className="inbox-actions">
      <button type="button" className="secondary" disabled={!unread || pending} onClick={()=>void perform(()=>read())}><CheckCheck size={17}/>{t('Marchează toate ca citite','Mark all as read')}</button>
      <button type="button" className="icon" aria-label={t('Actualizează notificările','Refresh notifications')} disabled={pending} onClick={()=>void perform(refresh)}><RefreshCw size={17}/></button>
    </div>
    <div className="inbox-filters" role="group" aria-label={t('Filtru notificări','Notification filter')}>
      <button type="button" aria-pressed={filter==='all'} onClick={()=>Filter('all')}>{t('Toate','All')}</button>
      <button type="button" aria-pressed={filter==='unread'} onClick={()=>Filter('unread')}>{t('Necitite','Unread')} ({unread})</button>
    </div>
    {stale && <p className="small muted" role="status">{t('Nu s-au putut actualiza notificările. Sunt afișate ultimele date disponibile.','Could not refresh notifications. Showing last available data.')}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {!shown.length && <div className="inbox-empty"><Bell size={25} aria-hidden="true"/><strong>{filter==='unread' ? t('Ai citit toate notificările.','You are all caught up.') : t('Nu ai notificări.','No notifications yet.')}</strong></div>}
    <div className="inbox-list" aria-busy={pending}>
      {shown.map(n => <article key={n.id} data-notice-id={n.id} data-read={String(n.read)} className={'inbox-row'+(n.read?'':' unread')}>
        <button type="button" className="notification-item" disabled={pending} onClick={()=>void perform(async()=>{if(!n.read) await read(n.id);await open(n);close(false);})}>
          <span className="inbox-item-copy">
            <strong>{!n.read && <span className="inbox-dot" aria-label={t('Necitită','Unread')}/>} {title(n.event)}</strong>
            {(n.reportNumber || n.reportPurpose) && <span className="inbox-report">{[n.reportNumber,n.reportPurpose].filter(Boolean).join(' · ')}</span>}
            {(n.employeeName || n.reportState) && <small>{[n.employeeName,n.reportState ? stateLabel(n.reportState):''].filter(Boolean).join(' · ')}</small>}
            <small>{new Date(n.at).toLocaleString(lang==='ro'?'ro-RO':'en-GB')}</small>
          </span>
          <ArrowUpRight size={17} aria-hidden="true"/>
        </button>
        {!n.read && <button type="button" className="icon inbox-read-one" aria-label={t('Marchează ca citită','Mark as read')+' · '+(n.reportNumber || title(n.event))} title={t('Marchează ca citită','Mark as read')} disabled={pending} onClick={()=>void perform(()=>read(n.id))}><Check size={17}/></button>}
      </article>)}
    </div>
    <p className="inbox-footer small muted">{t('Actualizare automată la 30 s. Toate notificările necitite și ultimele 100 citite.','Refresh every 30 s. All unread notifications and the latest 100 read.')}</p>
  </section>;
}
