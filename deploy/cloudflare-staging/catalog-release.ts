// Dedicated public catalogue rollout. The staging database and CRM are never bound here.
import { handleWorkerRequest, type WorkerEnv } from './worker';
type ReleaseEnv = WorkerEnv & { RELEASE_CATALOG_ONLY?: string };
export function allowedCatalogueRoute(path: string, method: string) {
  if (method === 'GET' && ['/api/health','/api/public/homepage','/api/categories/public','/api/banners/public','/api/catalog/public','/api/auth/me'].includes(path)) return true;
  if (['GET','POST','PATCH'].includes(method) && /^\/api\/admin\/crm\/(?:orders(?:\/[a-zA-Z0-9_-]{1,100})?|staff)$/.test(path)) return true;
  if (method === 'GET' && /^\/api\/media\/med_[a-zA-Z0-9_-]{6,64}$/.test(path)) return true;
  if (['GET','POST','PATCH','DELETE'].includes(method) && /^\/api\/admin\/(?:media|banners|categories|products)(?:\/[a-zA-Z0-9_-]+){0,2}$/.test(path)) return true;
  return false;
}
const json = (status:number, body:object) => new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function fetchRelease(request:Request,env:ReleaseEnv) {
  const url = new URL(request.url);
  if (url.pathname === '/_worker.js' || url.pathname.startsWith('/_worker.js/')) return new Response('Not found',{status:404});
  if (!env.DB || env.RELEASE_CATALOG_ONLY !== 'true') {
    return json(503,{error:'Boricart is preparing the catalogue. Please check back shortly.'});
  }
  if (url.pathname.startsWith('/api/')) {
    if (!allowedCatalogueRoute(url.pathname,request.method)) return json(403,{error:'Only catalogue and banner management is available. Orders are confirmed through WhatsApp.'});
    const safe: WorkerEnv = {...env,ENVIRONMENT:'production-catalog',ALLOWED_ORIGINS:url.origin,CATALOG_SOURCE:'d1',ENABLE_NATIVE_BUNDLES:'false',NATIVE_BUNDLES_STAGING_VERIFIED:'false',ENABLE_NATIVE_BUNDLE_SP6:'false',NATIVE_BUNDLE_SP6_STAGING_VERIFIED:'false',ENABLE_NATIVE_BUNDLE_LEARNING_KIT:'false',NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED:'false',DISABLE_LIVE_TRACKING:'true',DISABLE_AI_BILLING:'true'};
    const res=await handleWorkerRequest(request,safe);
    const h=new Headers(res.headers); if(!url.pathname.startsWith('/api/media/'))h.set('Cache-Control','no-store');
    return new Response(res.body,{status:res.status,headers:h});
  }
  if (!env.ASSETS) return json(503,{error:'Storefront files not configured.'});
  // Explicit SPA navigation without exposing build files or server code.
  const res=await env.ASSETS.fetch(request);
  if (res.status!==404 || request.method!=='GET' || !request.headers.get('Accept')?.includes('text/html')) return res;
  return env.ASSETS.fetch(new Request(new URL('/',request.url),request));
}
export default {fetch:fetchRelease};
