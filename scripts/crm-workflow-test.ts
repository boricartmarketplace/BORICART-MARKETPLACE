import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSign,generateKeyPairSync} from 'node:crypto';
import {createNodeSqliteD1Adapter} from '../deploy/cloudflare-staging/d1-sqlite-adapter';
import {fetchRelease} from '../deploy/cloudflare-staging/catalog-release';
import {fetchCrm} from '../deploy/cloudflare-staging/crm-standalone-release';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const key={...publicKey.export({format:'jwk'}),kid:'crm-test',alg:'RS256',use:'sig'};
const project='crm-test-project',owner='owner@boricart.test',closer='closer@boricart.test',agent='agent@boricart.test',other='other@boricart.test';
const jwt=(email:string,verified=true)=>{
 const iat=Math.floor(Date.now()/1000);
 const a=Buffer.from(JSON.stringify({alg:'RS256',kid:'crm-test'})).toString('base64url'),b=Buffer.from(JSON.stringify({iss:'https://securetoken.google.com/'+project,aud:project,sub:email,iat,exp:iat+3600,email,email_verified:verified,name:email.split('@')[0]})).toString('base64url');
 const sig=createSign('RSA-SHA256').update(a+'.'+b).sign(privateKey).toString('base64url');return a+'.'+b+'.'+sig
};
const adapter=await createNodeSqliteD1Adapter(':memory:',readFileSync('deploy/cloudflare-staging/schema.sql','utf8'));
const db=adapter.db;const migration=readFileSync('deploy/cloudflare-staging/migrations/0005_crm_workflow.sql','utf8');
const env:any={DB:db,RELEASE_CATALOG_ONLY:'true',ENABLE_CRM_WORKFLOW:'true',ROOT_ADMIN_EMAIL:owner,FIREBASE_PROJECT_ID:project,JWKS_OVERRIDE:{keys:[key]}};
const check=(s:string)=>console.log('PASS '+s);
async function req(path:string,method='GET',body?:unknown,who:string|null=owner,flags:Record<string,unknown>={}){
 const r=await (standalone?fetchCrm:fetchRelease)(new Request('https://www.boricart.com.ng'+path,{method,headers:{...(who?{Authorization:'Bearer '+jwt(who)}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),{...env,...flags});
 return {status:r.status,data:await r.json() as any,headers:r.headers};
}
const base='/api/admin/crm';
const standalone=process.argv.includes('--standalone');
const payload={requestId:'test-req-123456789',source:'sniper',externalOrderId:'SYNTHETIC-1',customerName:'Synthetic CRM Test',phone:'08000000000',state:'Lagos',city:'Sample',address:'Internal testing address',product:'Motion sensor light',package:'Four lights',quantity:4,totalAmount:28500,deliveryFee:0,orderDate:'2026-12-29T10:00:00+01:00',comment:'Recorded from a synthetic test'};
try{
 assert.equal((await req(base+'/orders','GET',undefined,owner,{ENABLE_CRM_WORKFLOW:'false'})).status,standalone?503:403);
 assert.equal((await req(base+'/orders')).status,503);
 await db.exec!(migration);await db.exec!(migration);
 assert.equal((await req(base+'/orders','GET',undefined,null)).status,401);
 assert.equal((await req(base+'/orders','GET',undefined,other)).status,403);
 assert.equal((await req('/api/orders','POST',payload)).status,standalone?404:403);
 assert.equal((await req('/api/abandoned-leads','POST',{})).status,standalone?404:403);
 if(standalone){let path='';const assets={fetch:async(r:Request)=>{path=new URL(r.url).pathname;return new Response('login')}};const x=await fetchCrm(new Request('https://crm.example.test/admin'),{...env,ASSETS:assets});assert.equal(x.status,200);assert.equal(path,'/');assert.equal((await fetchCrm(new Request('https://crm.example.test/_worker.js'),env)).status,404);}
 check('staging feature flag, additive migration, auth and live checkout remain locked');
 let r=await req(base+'/staff','POST',{email:closer,name:'Test closer',role:'closer'});assert.equal(r.status,201,JSON.stringify(r.data));
 r=await req(base+'/staff','POST',{email:agent,name:'Test agent',role:'delivery_agent'});assert.equal(r.status,201);
 r=await req(base+'/staff','POST',{email:other,name:'Other closer',role:'closer'});assert.equal(r.status,201);
 assert.equal((await req(base+'/staff','POST',{email:agent,name:'Bad role',role:'closer'},closer)).status,403);
 check('owner staff authorization, staff cannot provision accounts');
 r=await req(base+'/orders','POST',payload);assert.equal(r.status,201,JSON.stringify(r.data));const id=r.data.id;
 assert.equal((await req(base+'/orders','POST',{...payload,requestId:'another-request-id'})).data.duplicate,true);
 assert.equal((await req(base+'/orders','POST',{...payload,externalOrderId:''})).status,400);
 assert.equal((await req(base+'/orders?q=Synthetic')).data.total,1);
 let order=await req(base+'/orders/'+id);assert.equal(order.data.order.stage,'pending');assert.equal(order.data.order.payment_status,'unpaid');assert.equal(order.data.history[0].comment,payload.comment);assert.equal(order.data.order.created_at,'2026-12-29T09:00:00.000Z');
 check('idempotent order capture, searchable comments and WAT input saved as UTC');
 assert.equal((await req(base+'/orders','GET',undefined,closer)).data.total,0);
 assert.equal((await req(base+'/orders/'+id,'GET',undefined,closer)).status,404);
 r=await req(base+'/orders/'+id,'PATCH',{expectedVersion:0,closerEmail:closer,agentEmail:agent,comment:'Assigned closer and agent'});assert.equal(r.status,200,JSON.stringify(r.data));
 assert.equal((await req(base+'/orders','GET',undefined,other)).data.total,0);
 assert.equal((await req(base+'/orders','GET',undefined,closer)).data.total,1);
 assert.equal((await req(base+'/orders/'+id,'GET',undefined,agent)).status,200);
 check('assignment scopes customer records to assigned staff only');
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:1,stage:'contacted',paymentStatus:'paid',comment:'unauthorized'},closer)).status,403);
 r=await req(base+'/orders/'+id,'PATCH',{expectedVersion:1,stage:'contacted',comment:'Called customer; available tomorrow',nextFollowupAt:'2026-12-30T10:00:00+01:00'},closer);assert.equal(r.status,200,JSON.stringify(r.data));
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:1,comment:'stale'},closer)).status,409);
 assert.equal((await req(base+'/orders?status=contacted')).data.orders[0].latest_comment,'Called customer; available tomorrow');
 order=await req(base+'/orders/'+id);assert.equal(order.data.history.length,3);assert.equal(order.data.history[0].actor_name,'Test closer');assert.ok(Date.parse(order.data.history[0].at));
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:2,stage:'cancelled'},closer)).status,400);
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:2,stage:'delivered'},agent)).status,409);
 check('append-only comments, author, timestamps, stale-write conflict, status validation');
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:2,stage:'confirmed',comment:'Confirmed'},closer)).status,200);
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:3,stage:'dispatched',comment:'Sent to customer'},agent)).status,200);
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:4,stage:'delivered',comment:'Delivered'},agent)).status,200);
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:5,paymentStatus:'paid',comment:'verified remittance'},agent)).status,403);
 assert.equal((await req(base+'/orders/'+id,'PATCH',{expectedVersion:5,paymentStatus:'paid',comment:'Owner verified received funds'})).status,200);
 order=await req(base+'/orders/'+id);assert.equal(order.data.order.payment_status,'paid');assert.equal(order.data.order.stage,'delivered');assert.equal(order.data.history.length,7);
 const raw=await db.prepare('SELECT status,recognized_revenue FROM orders WHERE id=?').bind(id).first<any>();assert.equal(raw.status,'delivered');assert.equal(raw.recognized_revenue,28500);
 assert.equal(order.headers.get('Cache-Control'),'no-store');assert.ok(!JSON.stringify(order.data).includes('lookup_token_hash'));
 check('completed delivery and paid status, authorized revenue, no tokens in private response');
 console.log('All CRM workflow checks passed.');
}finally{adapter.close()}
