import assert from 'node:assert/strict';
import { fetchPrivatePreview } from '../deploy/cloudflare-staging/private-preview';
const base = 'https://boricart-staging-preview.example';
const password = 'deterministic-test-only-password-12345678';
const env = { ENVIRONMENT: 'staging', STAGING_PREVIEW_PASSWORD: password,
  ASSETS: {fetch:async()=>new Response('PRIVATE STORE',{headers:{'Cache-Control':'public,max-age=3600'}})} };
const request=(path:string,init?:RequestInit)=>new Request(base+path,init);
const main=async()=>{
  assert.equal((await fetchPrivatePreview(request('/'),{...env,STAGING_PREVIEW_PASSWORD:''})).status,503);
  assert.equal((await fetchPrivatePreview(request('/api/health'),env)).status,401);
  assert.equal((await fetchPrivatePreview(request('/assets/index.js'),env)).status,401);
  const redirect=await fetchPrivatePreview(request('/',{headers:{Accept:'text/html'}}),env);
  assert.equal(redirect.status,303); assert.equal(redirect.headers.get('Location'),'/__preview_login');
  const form=await fetchPrivatePreview(request('/__preview_login'),env);
  assert.equal(form.status,200);assert.ok((await form.text()).includes('Preview access code'));
  const login=(code:string,origin=base)=>request('/__preview_login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code})});
  assert.equal((await fetchPrivatePreview(login('incorrect'),env)).status,401);
  assert.equal((await fetchPrivatePreview(login(password,'https://other.example'),env)).status,403);
  const ok=await fetchPrivatePreview(login(password),env);
  assert.equal(ok.status,303);const cookie=ok.headers.get('Set-Cookie')!;
  assert.ok(cookie.includes('Secure; HttpOnly; SameSite=Strict'));
  const valid=await fetchPrivatePreview(request('/',{headers:{Cookie:cookie.split(';')[0]}}),env);
  assert.equal(await valid.text(),'PRIVATE STORE');assert.equal(valid.headers.get('Cache-Control'),'private, no-store');
  assert.equal((await fetchPrivatePreview(request('/',{headers:{Cookie:cookie.split(';')[0]+'x'}}),env)).status,401);
  assert.equal((await fetchPrivatePreview(request('/'),{...env,ENVIRONMENT:'production'})).status,503);
  console.log('PASS: fail-closed preview, unauthorized assets/API blocked, secure login cookie and no shared caching.');
};main().catch(e=>{console.error(e);process.exitCode=1});
