import { parseFinancialJson } from './decimal.mjs';
import { translate, requestErrorMessage } from './i18n.mjs';
let token = '';
// Keep an operation key after an ambiguous transport/server failure. Retrying the
// same command in this tab must recover the server's committed response instead of
// creating a second receipt, export or notification. Never persist payloads locally.
const unresolvedMutations = new Map<string, { key: string; until: number }>();
const mutationLifetimeMs = 24 * 60 * 60 * 1000;
const operationPrefix = 'decont.operation.';
export type ApiOptions = { operationId?: string; signal?: AbortSignal; responseType?: 'blob' };
export function newOperationId(): string { return crypto.randomUUID(); }

function persistedOperation(signature: string): { key: string; until: number } | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const value = sessionStorage.getItem(operationPrefix + signature);
    if (!value) return null;
    const found = JSON.parse(value);
    if (typeof found.key === 'string' && /^[0-9a-f-]{36}$/i.test(found.key)
        && typeof found.until === 'number' && found.until > Date.now())
      return found;
    sessionStorage.removeItem(operationPrefix + signature);
  } catch { /* Storage may be disabled by browser privacy policy. */ }
  return null;
}
function rememberOperation(signature: string, value: { key: string; until: number }) {
  unresolvedMutations.set(signature, value);
  try {
    if (typeof sessionStorage !== 'undefined')
      sessionStorage.setItem(operationPrefix + signature, JSON.stringify(value));
  } catch { /* In-memory retry remains safe within the current tab. */ }
}
function releaseOperation(signature: string) {
  unresolvedMutations.delete(signature);
  try {
    if (typeof sessionStorage !== 'undefined')
      sessionStorage.removeItem(operationPrefix + signature);
  } catch {}
}
async function mutationKey(path: string, method: string,
    payload: string | undefined, explicit?: string) {
  if (explicit) return { key: explicit, signature: '' };
  if (path.startsWith('/auth/')) return { key: newOperationId(), signature: '' };
  // Persist only the *digest* of a mutation identity and its random UUID.
  // Never place names, amounts, dates or whole request bodies into browser
  // storage. Replaying an uncertain request after a tab reload uses the same ID.
  const material = new TextEncoder().encode(method + '\\u0000' + path + '\\u0000' + (payload ?? ''));
  const hash = await crypto.subtle.digest('SHA-256', material);
  const signature = Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  for (const [id, value] of unresolvedMutations)
    if (value.until <= now) releaseOperation(id);
  const prior = unresolvedMutations.get(signature) || persistedOperation(signature);
  if (prior) {
    rememberOperation(signature, prior);
    return { key: prior.key, signature };
  }
  if (unresolvedMutations.size >= 64)
    releaseOperation(unresolvedMutations.keys().next().value!);
  const key = newOperationId();
  rememberOperation(signature, { key, until: now + mutationLifetimeMs });
  return { key, signature };
}
function mutationPayloadIdentity(body: unknown): string | undefined {
  if (body === undefined) return undefined;
  if (!(body instanceof FormData)) return JSON.stringify(body);
  // Avoid treating every multipart upload on the same path as the *same*
  // operation. File metadata is stable on retry and does not require reading
  // a 100-MiB upload into RAM to hash it. The server still verifies full
  // request bytes and rejects any accidental metadata collision as a 409.
  return JSON.stringify(Array.from(body.entries(), ([name, value]) =>
    typeof value === 'string'
      ? [name, 'text', value]
      : [name, 'file', value.name, value.size, value.type]
  ));
}
/** Tell the authenticated workspace to offer a safe return to sign-in on a 401. */
export const SESSION_EXPIRED_EVENT = 'decont:session-expired';
function handleExpiredSession(path: string, status: number): boolean {
  const expired =
    status === 401 &&
    !['/me', '/auth/login', '/auth/logout', '/auth/csrf'].includes(path);
  if (expired) {
    token = '';
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  return expired;
}
export class LocalizedRequestError extends Error {
  constructor(public readonly ro:string,public readonly en:string,public readonly code?:string){super(translate(ro,en));this.name='LocalizedRequestError';}
}
export function localizeRequestError(error:unknown,t:(ro:string,en:string)=>string=translate):string{
  if(error instanceof LocalizedRequestError)return t(error.ro,error.en);
  if(typeof error==='string')return error;
  if(error instanceof Error&&!(error instanceof TypeError)&&!(error instanceof SyntaxError)&&error.message.trim()&&!/stack trace|exception|SQLSTATE|https?:\/\/|^\s*at\s+/i.test(error.message))return error.message;
  return requestErrorMessage(null,503,t);
}
function problemError(problem:unknown,status:number){
  const code=problem&&typeof problem==='object'&&'code' in problem&&typeof problem.code==='string'?problem.code:undefined;
  return new LocalizedRequestError(requestErrorMessage(problem,status,(ro)=>ro),requestErrorMessage(problem,status,(_ro,en)=>en),code);
}
function expiredSessionError(){
  return new LocalizedRequestError('Sesiunea a expirat. Autentifică-te din nou.','Session expired. Sign in again.');
}
async function ensureCsrf(){
  if(token)return;
  try{
    const response=await fetch('/api/auth/csrf',{credentials:'same-origin'});
    if(!response.ok)throw Error();
    const result=await response.json();
    if(typeof result?.token!=='string'||!result.token.trim())throw Error();
    token=result.token;
  }catch{throw new LocalizedRequestError('Conexiunea cu serverul a eșuat.','Server connection failed.');}
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown, options: ApiOptions = {}): Promise<T> {
  if(method!=='GET')await ensureCsrf();
  const headers: Record<string, string> = { 'X-Money-Format': 'exact-v1' };
  const payload = body instanceof FormData ? undefined : mutationPayloadIdentity(body);
  const operation = method !== 'GET'
    ? await mutationKey(path, method, mutationPayloadIdentity(body), options.operationId) : null;
  if (operation) {
    headers['X-CSRF-TOKEN'] = token;
    headers['Idempotency-Key'] = operation.key;
  }
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  let response:Response;
  try {
    response = await fetch('/api' + path, {
    method,
    headers,
    credentials: 'same-origin',
    signal: options.signal,
    body: body instanceof FormData ? body : payload,
    });
  } catch(error) {
    if(options.signal?.aborted || (error instanceof Error && error.name==='AbortError'))throw error;
    throw method==='GET'
      ?new LocalizedRequestError('Conexiunea cu serverul a eșuat. Verifică legătura și reîncearcă.','Server connection failed. Check your connection and try again.')
      :problemError(null,503);
  }
  if (!response.ok) {
    // A timeout, server error, or serializable/unique-key race may occur
    // after another worker committed this same mutation. Keep the operation
    // key until the exact committed result can be replayed.
    if (handleExpiredSession(path, response.status)) throw expiredSessionError();
    const p = await response
      .json()
      .catch(() => ({ ro: 'Server indisponibil.', en: 'Server unavailable.' }));
    const uncertain = response.status >= 500 || response.status === 408
      || response.status === 429
      || (response.status === 409 && p?.code === 'concurrent_write');
    if (operation?.signature && !uncertain) releaseOperation(operation.signature);
    throw problemError(p,response.status);
  }
  let result:T;
  try { result = response.status === 204 ? (undefined as T) : options.responseType==='blob' ? await response.blob() as T : parseFinancialJson(await response.text()); }
  catch { throw problemError(null,503); }
  if (operation?.signature) releaseOperation(operation.signature);
  if (['/auth/login', '/auth/logout', '/auth/change-password'].includes(path)) token = '';
  return result;
}
export async function upload(
  path: string,
  body: FormData,
  progress: (percent: number) => void,
  headers: Record<string, string> = {},
  key = crypto.randomUUID(),
) {
  await ensureCsrf();
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api' + path);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Money-Format', 'exact-v1');
    xhr.setRequestHeader('X-CSRF-TOKEN', token);
    xhr.setRequestHeader('Idempotency-Key', key);
    Object.entries(headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new LocalizedRequestError('Încărcarea nu a putut fi confirmată. Verifică documentele înainte de a reîncerca.','Upload failed or could not be confirmed. Check the documents before retrying.'));
    xhr.onload = () => {
      // Some session-expiry responses are empty; notify before parsing their body.
      if (handleExpiredSession(path, xhr.status)) {
        reject(expiredSessionError());
        return;
      }
      let result;
      try {
        result = parseFinancialJson(xhr.responseText);
      } catch {
        reject(xhr.status>=200&&xhr.status<300?problemError(null,503):problemError(null,xhr.status));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        progress(100);
        resolve(result);
      } else {
        reject(
          problemError(result,xhr.status),
        );
      }
    };
    xhr.send(body);
  });
}
