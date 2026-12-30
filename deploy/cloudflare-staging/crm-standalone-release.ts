import {handleWorkerRequest,type WorkerEnv} from './worker';
import {handlePublicOrder} from './crm-native-intake';
const json=(status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function fetchCrm(request:Request,env:WorkerEnv){
 const u=new URL(request.url),p=u.pathname;
 if(p==='/_worker.js'||p.startsWith('/_worker.js/'))return json(404,'Not found');
 if(p.startsWith('/api/public/order-form/')){try{const result=await handlePublicOrder(request,env);return new Response(JSON.stringify(result.body),{status:result.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}})}catch{return json(503,'Could not process the order. Please retry or contact support.')}}
 if(p.startsWith('/api/')){
   if(!env.DB||env.ENABLE_CRM_WORKFLOW!=='true')return json(503,'Private CRM storage not configured.');
   if(!(p==='/api/auth/me'&&request.method==='GET')&&!(['GET','POST','PATCH'].includes(request.method)&&/^\/api\/admin\/crm\/(?:orders(?:\/[a-zA-Z0-9_-]{1,100})?|staff|staff-management|inventory(?:\/(?:agents|products|movements))?|forms(?:\/[a-z0-9-]{1,50})?|finance(?:\/expenses(?:\/exp_[a-f0-9]{32})?)?)$/.test(p)))return json(404,'Not found');
   const res=await handleWorkerRequest(request,{...env,ENVIRONMENT:'production-crm',ALLOWED_ORIGINS:u.origin,ENABLE_NATIVE_BUNDLES:'false',NATIVE_BUNDLES_STAGING_VERIFIED:'false',DISABLE_LIVE_TRACKING:'true',DISABLE_AI_BILLING:'true'});
   const headers=new Headers(res.headers);headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex, nofollow');
   return new Response(res.body,{status:res.status,headers});
 }
 if(!env.ASSETS)return json(503,'CRM assets not configured.');
 if(request.method!=='GET'&&request.method!=='HEAD')return json(405,'Method not allowed');
 if(/^\/order\/[a-z0-9-]{1,50}\/?$/.test(p)){const res=await env.ASSETS.fetch(new Request(new URL('/',u),request));const h=new Headers(res.headers);h.delete('X-Frame-Options');h.set('Content-Security-Policy',"frame-ancestors 'self' https://shopatboricart.com.ng https://www.shopatboricart.com.ng");h.set('Cache-Control','no-store');h.set('X-Robots-Tag','noindex, nofollow');return new Response(res.body,{status:res.status,headers:h});}
 if(p==='/'||p==='/admin'||p==='/admin/')return env.ASSETS.fetch(new Request(new URL('/',u),request));
 if(!p.startsWith('/assets/'))return json(404,'Not found');
 return env.ASSETS.fetch(request);
}
export default {fetch:fetchCrm};
