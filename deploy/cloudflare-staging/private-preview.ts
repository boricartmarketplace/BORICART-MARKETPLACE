import worker, { type WorkerEnv } from './worker';

type PreviewEnv = WorkerEnv & { STAGING_PREVIEW_PASSWORD?: string };
const COOKIE = '__Host-boricart-preview';
const LOGIN = '/__preview_login';
const SESSION_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function hex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}
function equals(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function hash(value: string) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}
async function signature(secret: string, expiry: number) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode('boricart-staging-preview:' + expiry)));
}
async function authorized(request: Request, secret: string) {
  const value = (request.headers.get('Cookie') || '').split(';')
    .map(part => part.trim()).find(part => part.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || '';
  const match = /^(\d{10})\.([a-f0-9]{64})$/.exec(value);
  if (!match) return false;
  const expiry = Number(match[1]);
  const now = Math.floor(Date.now() / 1000);
  return expiry > now && expiry <= now + SESSION_SECONDS && equals(match[2], await signature(secret, expiry));
}
function loginPage(error = false) {
  // No user input is reflected into this HTML.
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Boricart Private Preview</title><style>body{margin:0;display:grid;min-height:100vh;place-items:center;background:linear-gradient(140deg,#ffe5ab,#e0f2ed);font:16px system-ui;color:#171717}.box{width:min(88vw,420px);box-sizing:border-box;padding:32px;border-radius:24px;background:#fff;box-shadow:0 12px 60px #243f3825}h1{font-size:30px;margin:0 0 12px}p{line-height:1.55;color:#475569}label{display:block;font-weight:600;margin:24px 0 8px}input,button{width:100%;font:inherit;padding:14px;border-radius:12px;box-sizing:border-box}input{border:1px solid #cbd5e1}button{margin-top:16px;border:0;background:#f5a623;color:#171717;font-weight:700;cursor:pointer}.error{color:#b42318}.tag{font-weight:700;color:#985600;font-size:13px;letter-spacing:.12em}</style></head><body><main class="box"><div class="tag">BORICART · PRIVATE PREVIEW</div><h1>Everyday solutions.</h1><p>This is a protected staging website for the Boricart team. It is not the live shop.</p>${error ? '<p class="error" role="alert">Incorrect access code. Please try again.</p>' : ''}<form method="post" action="${LOGIN}"><label for="code">Preview access code</label><input id="code" name="code" type="password" autocomplete="current-password" required maxlength="128"><button type="submit">Open preview</button></form></main></body></html>`, {
    status: error ? 401 : 200,
    headers: {...headers, 'Referrer-Policy': 'same-origin', 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"},
  });
}
function deny(status = 401) {
  return new Response('Private staging preview. Sign in first.', {status, headers});
}
export async function fetchPrivatePreview(request: Request, env: PreviewEnv) {
  const url = new URL(request.url);
  const secret = env.STAGING_PREVIEW_PASSWORD || '';
  // This entrypoint is exclusive to staging. Even a misconfigured secret fails closed.
  if (env.ENVIRONMENT !== 'staging' || secret.length < 24) return deny(503);
  if (url.pathname === LOGIN && request.method === 'GET') return loginPage();
  if (url.pathname === LOGIN && request.method === 'POST') {
    const origin = request.headers.get('Origin');
    const sameOrigin = origin === url.origin || ((!origin || origin === 'null') && request.headers.get('Sec-Fetch-Site') === 'same-origin');
    if (!sameOrigin || !request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return deny(403);
    const raw = await request.text();
    if (raw.length > 512) return deny(413);
    const code = new URLSearchParams(raw).get('code') || '';
    if (!equals(await hash(code), await hash(secret))) return loginPage(true);
    const expiry = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
    return new Response(null,{status:303,headers:{...headers,Location:'/',
      'Set-Cookie': `${COOKIE}=${expiry}.${await signature(secret,expiry)}; Path=/; Max-Age=${SESSION_SECONDS}; Secure; HttpOnly; SameSite=Strict`}});
  }
  if (!(await authorized(request,secret))) {
    if (request.method === 'GET' && !url.pathname.startsWith('/api/') && (request.headers.get('Accept') || '').includes('text/html')) {
      return new Response(null,{status:303,headers:{...headers,Location:LOGIN}});
    }
    return deny();
  }
  const response = await worker.fetch(request,env);
  // Never allow shared caching of a private preview, including static assets.
  const out = new Headers(response.headers);
  for (const [name,value] of Object.entries(headers)) out.set(name,value);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers:out});
}
export default {fetch:fetchPrivatePreview};
