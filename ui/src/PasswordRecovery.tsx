import { Input } from './components/ui/input';
import { Button } from './components/ui/button';
import React, { useRef, useState } from 'react';
import { localizeRequestError } from './api';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { passwordProblems } from './formValidation.mjs';
import { LocalizedRequestError } from './api';
export default function PasswordRecovery({ t }: any) {
  const [open, O] = useState(false),
    [username, U] = useState(''),
    [password, P] = useState(''),
    [message, M] = useState(''),
    [failed, Failed] = useState(false),
    [busy, B] = useState(false);
  const pending=useRef(false);
  const params = new URLSearchParams(location.search);
  const token = params.get('resetToken'),
    userId = params.get('resetUser');
  return (
    <div data-ui-workflow="password-recovery" className="password-recovery">
      {!token && !open ? (
        <button className="text-button" type="button" onClick={() => O(true)}>
          {t('Ai uitat parola?', 'Forgot password?')}
        </button>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if(pending.current)return;
            const root=e.currentTarget;
            if(token&&!validateFields(root,[{key:'password',message:passwordProblems(password,t)}]))return;
            pending.current=true;B(true);M('');Failed(false);
            try {
              if (token && userId) {
                await api('/auth/reset-password', 'POST', { userId, token, password });
                history.replaceState(null, '', location.pathname);
                M(
                  t(
                    'Parola a fost schimbată. Autentifică-te cu noua parolă.',
                    'Password changed. Sign in with the new password.',
                  ),
                );
                P('');O(false);
              } else {
                const result = await api('/auth/forgot-password', 'POST', { worker: username.trim() });
                M(t(result.ro, result.en));
              }
            } catch (error) {
              Failed(true);M(localizeRequestError(error,t));
              if(error instanceof LocalizedRequestError&&error.code==='password')validateFields(root,[{key:'password',message:localizeRequestError(error,t)}]);
            } finally {
              pending.current=false;B(false);
            }
          }}
        >
          <Field validationKey={token?'password':'username'} name={token ? t('Parolă nouă', 'New password') : t('Cod Worker', 'Worker code')} note={token?t('Minimum 8 caractere: literă mare, literă mică, cifră și simbol.','At least 8 characters: uppercase, lowercase, digit and symbol.'):undefined}>
            <Input
              required
              type={token ? 'password' : 'text'}
              minLength={token ? 8 : 1}
              autoComplete={token?'new-password':'username'}
              disabled={busy}
              value={token ? password : username}
              onChange={(e) => (token ? P(e.target.value) : U(e.target.value))}
            />
          </Field>
          <div className="actions"><Button variant="outline" type="submit" className="secondary" disabled={busy}>
            {busy?t('Se procesează…','Processing…'):token
              ? t('Schimbă parola', 'Reset password')
              : t('Solicită linkul de resetare', 'Request reset link')}
          </Button>
          {!token&&<button type="button" className="text-button" disabled={busy} onClick={()=>{O(false);U('');M('');Failed(false);}}>{t('Înapoi la autentificare','Back to sign in')}</button>}</div>
        </form>
      )}
      {message && <p role={failed?'alert':'status'} className={failed?'error':'small'}>{message}</p>}
    </div>
  );
}
