import { roleLabel } from './UiLabels';
import { useRef, useState } from 'react';
import { api, localizeRequestError } from './api';
import { Field } from './Fields';
import { Card } from './components/ui/card';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/select';
import { PageHeader } from './components/layout/PageHeader';

type Profile = {
  id: string;
  name: string;
  userName: string;
  email: string;
  worker: string;
  roles: string[];
};
type Props = { me: Profile; lang: string; setLanguage: (language: string) => void };
const copy = {
  ro: {
    title: 'Profilul meu',
    name: 'Nume',
    username: 'Utilizator',
    email: 'Email',
    worker: 'Cod Worker',
    roles: 'Roluri',
    language: 'Limba interfeței',
    password: 'Schimbă parola',
    current: 'Parola actuală',
    next: 'Parola nouă',
    confirm: 'Confirmă parola nouă',
    hint: 'Minimum 12 caractere, cu majuscule, minuscule, cifre și simboluri.',
    mismatch: 'Parolele noi nu coincid. Introdu aceeași parolă în ambele câmpuri.',
    saved: 'Parola a fost schimbată. Celelalte sesiuni au fost închise.',
    saving: 'Se salvează…',
    help: 'Pentru modificarea datelor de profil sau a rolurilor, contactează administratorul.',
  },
  en: {
    title: 'My profile',
    name: 'Name',
    username: 'Username',
    email: 'Email',
    worker: 'Worker code',
    roles: 'Roles',
    language: 'Interface language',
    password: 'Change password',
    current: 'Current password',
    next: 'New password',
    confirm: 'Confirm new password',
    hint: 'At least 12 characters, with uppercase, lowercase, numbers and symbols.',
    mismatch: 'The new passwords do not match. Enter the same password in both fields.',
    saved: 'Password changed. Other sessions have been signed out.',
    saving: 'Saving…',
    help: 'Contact your administrator to change your profile details or roles.',
  },
};
export default function ProfilePage({ me, lang, setLanguage }: Props) {
  const c = lang === 'en' ? copy.en : copy.ro;
  const [current, Current] = useState(''),
    [next, Next] = useState(''),
    [confirm, Confirm] = useState(''),
    [busy, Busy] = useState(false),
    [error, Error] = useState(''),
    [saved, Saved] = useState(false);
  const pending=useRef(false);
  const mismatch=!!confirm&&next!==confirm;
  return (
    <>
      <PageHeader>
        <h1>{c.title}</h1>
      </PageHeader>
      <div data-ui-workflow="profile" className="profile-layout lm-profile-layout">
      <Card asChild className="tw:block tw:gap-0">
      <section className="panel profile-panel">
        <div className="lm-profile-identity" aria-hidden="true"><span className="avatar">{me.name?.slice(0, 2).toUpperCase()}</span></div>
        <dl className="profile-facts">
          {[
            [c.name, me.name],
            [c.username, me.userName],
            [c.email, me.email],
            [c.worker, me.worker],
            [c.roles, me.roles.map((r) => roleLabel(r,(ro,en)=>lang==='en'?en:ro)).join(' · ')],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">{c.help}</p>
        <Field name={c.language}>
          <NativeSelect value={lang} onChange={(e) => setLanguage(e.target.value)}>
            <option value="ro">Română</option>
            <option value="en">English</option>
          </NativeSelect>
        </Field>
      </section>
      </Card>
      <Card asChild className="tw:block tw:gap-0">
      <section className="panel profile-panel">
        <h2>{c.password}</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if(pending.current)return;
            Saved(false);
            Error('');
            if (next !== confirm) {
              Error(c.mismatch);
              return;
            }
            pending.current=true;Busy(true);
            try {
              await api('/auth/change-password', 'POST', { current, new: next });
              Current('');
              Next('');
              Confirm('');
              Saved(true);
            } catch (e) {
              Error(localizeRequestError(e,(ro,en)=>lang==='en'?en:ro));
            } finally {
              pending.current=false;Busy(false);
            }
          }}
        >
          <Field name={c.current}>
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={current}
              disabled={busy}
              onChange={(e) => {Current(e.target.value);Saved(false);Error('');}}
            />
          </Field>
          <Field name={c.next} note={c.hint}>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={next}
              disabled={busy}
              onChange={(e) => {Next(e.target.value);Saved(false);Error('');}}
            />
          </Field>
          <Field name={c.confirm}>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={confirm}
              disabled={busy}
              aria-invalid={mismatch||undefined}
              onChange={(e) => {Confirm(e.target.value);Saved(false);Error('');}}
            />
          </Field>
          {mismatch&&<p className="issue warning" role="status">{c.mismatch}</p>}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p className="success" role="status">
              {c.saved}
            </p>
          )}
          <Button className="primary" disabled={busy||!current||next.length<12||confirm.length<12}>
            {busy ? c.saving : c.password}
          </Button>
        </form>
      </section>
      </Card>
      </div>
    </>
  );
}
