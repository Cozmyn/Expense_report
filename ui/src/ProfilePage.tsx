import { useState } from 'react';
import { api } from './api';
import { Field } from './Fields';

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
const roles: Record<string, [string, string]> = {
  Employee: ['Angajat', 'Employee'],
  Manager: ['Manager', 'Manager'],
  Finance: ['Financiar', 'Finance'],
  Admin: ['Administrator', 'Administrator'],
  Auditor: ['Auditor', 'Auditor'],
  FinanceReopen: ['Redeschidere contabilă', 'Accounting reopen'],
};
export default function ProfilePage({ me, lang, setLanguage }: Props) {
  const c = lang === 'en' ? copy.en : copy.ro;
  const [current, Current] = useState(''),
    [next, Next] = useState(''),
    [confirm, Confirm] = useState(''),
    [busy, Busy] = useState(false),
    [error, Error] = useState(''),
    [saved, Saved] = useState(false);
  return (
    <>
      <div className="page-heading">
        <h1>{c.title}</h1>
      </div>
      <div className="profile-layout">
      <section className="panel profile-panel">
        <dl className="profile-facts">
          {[
            [c.name, me.name],
            [c.username, me.userName],
            [c.email, me.email],
            [c.worker, me.worker],
            [c.roles, me.roles.map((r) => roles[r]?.[lang === 'en' ? 1 : 0] || r).join(' · ')],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">{c.help}</p>
        <Field name={c.language}>
          <select value={lang} onChange={(e) => setLanguage(e.target.value)}>
            <option value="ro">Română</option>
            <option value="en">English</option>
          </select>
        </Field>
      </section>
      <section className="panel profile-panel">
        <h2>{c.password}</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            Saved(false);
            Error('');
            if (next !== confirm) {
              Error(c.mismatch);
              return;
            }
            Busy(true);
            try {
              await api('/auth/change-password', 'POST', { current, new: next });
              Current('');
              Next('');
              Confirm('');
              Saved(true);
            } catch (e) {
              Error((e as Error).message);
            } finally {
              Busy(false);
            }
          }}
        >
          <Field name={c.current}>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => Current(e.target.value)}
            />
          </Field>
          <Field name={c.next} note={c.hint}>
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={next}
              onChange={(e) => Next(e.target.value)}
            />
          </Field>
          <Field name={c.confirm}>
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={confirm}
              onChange={(e) => Confirm(e.target.value)}
            />
          </Field>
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
          <button className="primary" disabled={busy}>
            {busy ? c.saving : c.password}
          </button>
        </form>
      </section>
      </div>
    </>
  );
}
