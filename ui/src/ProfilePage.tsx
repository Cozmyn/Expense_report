import { roleLabel } from './UiLabels';
import { useRef, useState } from 'react';
import { api, localizeRequestError, LocalizedRequestError } from './api';
import { Field, validateFields } from './Fields';
import { passwordProblems } from './formValidation.mjs';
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
    username: 'Cod Worker / utilizator',
    email: 'Email',
    worker: 'Cod Worker',
    roles: 'Roluri',
    language: 'Limba interfeței',
    password: 'Schimbă parola',
    current: 'Parola actuală',
    next: 'Parola nouă',
    confirm: 'Confirmă parola nouă',
    hint: 'Minimum 8 caractere, cu majuscule, minuscule, cifre și simboluri.',
    mismatch: 'Parolele noi nu coincid. Introdu aceeași parolă în ambele câmpuri.',
    saved: 'Parola a fost schimbată. Celelalte sesiuni au fost închise.',
    saving: 'Se salvează…',
    help: 'Pentru modificarea datelor de profil sau a rolurilor, contactează administratorul.',
  },
  en: {
    title: 'My profile',
    name: 'Name',
    username: 'Worker code / username',
    email: 'Email',
    worker: 'Worker code',
    roles: 'Roles',
    language: 'Interface language',
    password: 'Change password',
    current: 'Current password',
    next: 'New password',
    confirm: 'Confirm new password',
    hint: 'At least 8 characters, with uppercase, lowercase, numbers and symbols.',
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
            ...(me.worker!==me.userName?[[c.worker,me.worker]]:[]),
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
            const root=e.currentTarget;
            const t=(ro:string,en:string)=>lang==='en'?en:ro;
            if(!validateFields(root,[{key:'current',message:!current?t('Parola actuală: completează câmpul.','Current password: complete this field.'):''},{key:'next',message:passwordProblems(next,t)},{key:'confirm',message:next!==confirm?c.mismatch:''}]))return;
            pending.current=true;Busy(true);
            try {
              await api('/auth/change-password', 'POST', { current, new: next });
              Current('');
              Next('');
              Confirm('');
              Saved(true);
            } catch (e) {
              const message=localizeRequestError(e,(ro,en)=>lang==='en'?en:ro);
              Error(message);
              if(e instanceof LocalizedRequestError&&['password','current_password'].includes(e.code||''))validateFields(root,[{key:e.code==='current_password'?'current':'next',message}]);
            } finally {
              pending.current=false;Busy(false);
            }
          }}
        >
          <Field validationKey="current" name={c.current}>
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={current}
              disabled={busy}
              onChange={(e) => {Current(e.target.value);Saved(false);Error('');}}
            />
          </Field>
          <Field validationKey="next" name={c.next} note={c.hint}>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={next}
              disabled={busy}
              onChange={(e) => {Next(e.target.value);Saved(false);Error('');}}
            />
          </Field>
          <Field validationKey="confirm" name={c.confirm}>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirm}
              disabled={busy}
              aria-invalid={mismatch||undefined}
              onChange={(e) => {Confirm(e.target.value);Saved(false);Error('');}}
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
          <Button className="primary" disabled={busy}>
            {busy ? c.saving : c.password}
          </Button>
        </form>
      </section>
      </Card>
      </div>
    </>
  );
}
