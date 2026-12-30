import type {D1LikeDatabase} from './d1-sqlite-adapter';
import type {WorkerEnv} from './worker';
import {NIGERIAN_STATES} from '../../src/constants/deliveryConstants';
type Offer={id:string;title:string;units:number;price:number};
type FormRow={slug:string;product:string;packages_json:string;payment_policy:'pod'|'quickwipe';pixel_id:string;active:number;version:number;updated_at:string;updated_by:string};
type Result={status:number;body:Record<string,unknown>};
const ok=(body:Record<string,unknown>,status=200):Result=>({status,body});
const fail=(status:number,error:string):Result=>({status,body:{error}});
const clean=(x:unknown,n:number)=>typeof x==='string'?x.trim().slice(0,n):'';
const slugOK=(x:string)=>/^[a-z0-9-]{1,50}$/.test(x);
const validPixel=(x:string)=>!x||/^\d{10,20}$/.test(x);
const phone=(x:unknown)=>{const s=clean(x,40).replace(/[\s()-]/g,'');if(/^0[789]\d{9}$/.test(s))return '+234'+s.slice(1);if(/^\+?234[789]\d{9}$/.test(s))return '+'+s.replace(/^\+/,'');return null};
const hex=(a:ArrayBuffer)=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
const digest=async(x:string)=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x)));
const mac=async(secret:string,x:string)=>{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(x)))};
const id=(prefix:string)=>prefix+crypto.randomUUID().replace(/-/g,'');
const parseOffers=(value:unknown):Offer[]|null=>{
 if(!Array.isArray(value)||!value.length||value.length>12)return null;
 const out:Offer[]=[],seen=new Set<string>();
 for(const v of value){if(!v||typeof v!=='object')return null;const a=v as Record<string,unknown>,k=clean(a.id,40),title=clean(a.title,150),units=a.units,price=a.price;
 if(!slugOK(k)||seen.has(k)||!title||typeof units!=='number'||!Number.isSafeInteger(units)||units<1||units>1000||typeof price!=='number'||!Number.isSafeInteger(price)||price<1||price>10000000)return null;seen.add(k);out.push({id:k,title,units,price})}
 return out;
};
const rowOffers=(r:FormRow)=>{try{return parseOffers(JSON.parse(r.packages_json))}catch{return null}};
const schemaReady=async(db:D1LikeDatabase)=>(await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('orders','crm_order_workflows','crm_order_history','crm_public_forms','crm_native_requests','crm_native_rate')").first<{n:number}>())?.n===6;
const publicSpec=(r:FormRow,offers:Offer[],siteKey:string)=>({slug:r.slug,product:r.product,packages:offers,paymentPolicy:r.payment_policy,pixelId:r.pixel_id,siteKey,version:r.version});
export async function handleNativeFormAdmin(db:D1LikeDatabase,actor:{email:string;role:string},method:string,path:string,body:Record<string,unknown>|null,configured:boolean):Promise<Result>{
 if(actor.role!=='overall_admin')return fail(403,'Owner access required.');
 if(!await schemaReady(db))return fail(503,'Form migration required.');
 const base='/api/admin/crm/forms';
 if(method==='GET'&&path===base){const rows=await db.prepare('SELECT * FROM crm_public_forms ORDER BY slug').all<FormRow>();return ok({forms:rows.results.map(r=>({...r,packages:rowOffers(r),packages_json:undefined})),securityConfigured:configured})}
 const m=path.match(/^\/api\/admin\/crm\/forms\/([a-z0-9-]{1,50})$/);if(!m||method!=='PATCH'||!body)return fail(404,'Form route not found.');
 const row=await db.prepare('SELECT * FROM crm_public_forms WHERE slug=?').bind(m[1]).first<FormRow>();if(!row)return fail(404,'Unknown form.');
 const offers=parseOffers(body.packages),product=clean(body.product,150),pixel=clean(body.pixelId,24),policy=clean(body.paymentPolicy,25),active=body.active,version=body.expectedVersion;
 if(!offers||!product||!validPixel(pixel)||!['pod','quickwipe'].includes(policy)||typeof active!=='boolean'||!Number.isInteger(version))return fail(400,'Check all package prices, quantities, payment policy, pixel and version.');
 if(active&&!configured)return fail(409,'Form security must be configured before activation.');
 const result=await db.prepare('UPDATE crm_public_forms SET product=?,packages_json=?,pixel_id=?,payment_policy=?,active=?,version=version+1,updated_at=?,updated_by=? WHERE slug=? AND version=?').bind(product,JSON.stringify(offers),pixel,policy,active?1:0,new Date().toISOString(),actor.email,row.slug,version).run();
 return result.meta.changes===1?ok({ok:true}):fail(409,'This form changed. Refresh and retry.');
}
export const publicIntakeConfigured=(env:WorkerEnv)=>env.ENABLE_PUBLIC_ORDER_FORMS==='true'&&!!env.PUBLIC_ORDER_TURNSTILE_SITE_KEY&&!!env.PUBLIC_ORDER_TURNSTILE_SECRET;
export async function handlePublicOrder(request:Request,env:WorkerEnv):Promise<Result>{
 const db=env.DB,u=new URL(request.url),match=u.pathname.match(/^\/api\/public\/order-form\/([a-z0-9-]{1,50})$/);
 if(!db||!publicIntakeConfigured(env)||!await schemaReady(db))return fail(503,'Order form is temporarily unavailable. Please contact Boricart support.');
 if(!match)return fail(404,'Form not found.');
 const row=await db.prepare('SELECT * FROM crm_public_forms WHERE slug=? AND active=1').bind(match[1]).first<FormRow>(),offers=row&&rowOffers(row);
 if(!row||!offers)return fail(404,'This order form is not active.');
 if(request.method==='GET')return ok({form:publicSpec(row,offers,env.PUBLIC_ORDER_TURNSTILE_SITE_KEY!)});
 if(request.method!=='POST')return fail(405,'Method not allowed.');
 if(request.headers.get('Origin')!==u.origin||!request.headers.get('Content-Type')?.toLowerCase().includes('application/json'))return fail(403,'Invalid order origin.');
 const size=Number(request.headers.get('Content-Length'));if(Number.isFinite(size)&&size>10000)return fail(413,'Request too large.');
 let body:Record<string,unknown>;
 try{const raw=await request.text();if(raw.length>10000)return fail(413,'Request too large.');body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'Invalid order.');}catch{return fail(400,'Invalid order.')}
 const req=clean(body.requestId,100),packageId=clean(body.packageId,40),name=clean(body.customerName,120),ph=phone(body.phone),wa=body.whatsapp?phone(body.whatsapp):null,email=clean(body.email,254),state=clean(body.state,60),city=clean(body.city,100),address=clean(body.address,500),token=clean(body.turnstileToken,2048),offer=offers.find(o=>o.id===packageId),consent=body.measurementConsent===true;
 const canonicalState=NIGERIAN_STATES.find(a=>a===state);
 if(body.website||!/^[a-zA-Z0-9_-]{20,100}$/.test(req)||!offer||name.length<2||!ph||body.whatsapp&&!wa||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!canonicalState||city.length<2||address.length<8||body.ready!==true||body.privacyAccepted!==true)return fail(400,'Please complete your name, valid Nigerian phone, city, state, address and readiness confirmation.');
 if(body.formVersion!==row.version)return fail(409,'The offer has changed. Refresh and select your package again.');
 const secret=env.PUBLIC_ORDER_TURNSTILE_SECRET!,fingerprint=await mac(secret,'request:'+JSON.stringify([row.slug,offer.id,name,ph,wa,email,state,city,address,consent]));
 const replay=await db.prepare('SELECT r.fingerprint,o.order_number FROM crm_native_requests r JOIN orders o ON o.id=r.order_id WHERE r.request_id=?').bind(req).first<{fingerprint:string;order_number:string}>();
 if(replay)return replay.fingerprint===fingerprint?ok({ok:true,duplicate:true,orderNumber:replay.order_number}):fail(409,'This submission reference has already been used.');
 if(!token)return fail(400,'Please complete the security check.');
 try{
 const verification=new URLSearchParams({secret,response:token});
 const ip=request.headers.get('CF-Connecting-IP');if(ip)verification.set('remoteip',ip);
 const resp=await (env.FETCH_OVERRIDE||fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:verification});
 const v=await resp.json() as {success?:boolean;hostname?:string;action?:string};
 if(!resp.ok||v.success!==true||v.hostname!==u.hostname||v.action!=='boricart_order')return fail(400,'Security check expired or failed. Please try again.');
 }catch{return fail(503,'Security check temporarily unavailable. Try again shortly.')}
 const stamp=new Date().toISOString(),clock=Date.now(),bucket=Math.floor(clock/600000),ipHash=await mac(secret,'rate:'+bucket+':'+(request.headers.get('CF-Connecting-IP')||'unknown'));
 const rate=await db.prepare('INSERT INTO crm_native_rate(rate_key,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(rate_key) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(ipHash,clock+1200000).first<{attempts:number}>();
 if(!rate||rate.attempts>10)return fail(429,'Too many order attempts. Please wait ten minutes or contact support.');
 // Retain only a keyed, time-bucketed rate hash. Old entries can be purged automatically.
 if(Math.random()<0.1)await db.prepare('DELETE FROM crm_native_rate WHERE expires_at<?').bind(clock).run();
 const dedupe=await mac(secret,'dedupe:'+row.slug+':'+packageId+':'+ph+':'+Math.floor(clock/1800000));
 const duplicate=await db.prepare('SELECT request_id FROM crm_native_requests WHERE dedupe_key=?').bind(dedupe).first();
 if(duplicate)return fail(409,'We recently received a request for this package from that number. Please contact support if you need another order.');
 const orderId=id('ord_'),number='BC-'+crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase(),event=id('lead_'),history=id('ev_');
 const item=JSON.stringify([{productName:row.product,packageTitle:offer.title,units:offer.units,quantity:1,price:offer.price}]);
 const outside= row.payment_policy==='quickwipe'&&!(['Lagos','FCT - Abuja'].includes(canonicalState!)||canonicalState==='Rivers'&&/port\s*harcourt/i.test(city));
 const deposit=outside?1:0,paymentTerm=outside?'deposit_required':'cod_full',depositStatus=outside?'pending':'not_required';
 const safeUtm=(v:unknown)=>clean(v,120);
 try{
 await db.batch([
 db.prepare(`INSERT INTO orders(id,order_number,source_domain,offer_type,offer_slug,crm_source_tag,idempotency_key,customer_name,phone,whatsapp_number,email,state,city,delivery_address,items_json,subtotal,delivery_fee,delivery_mode,total_amount,payment_status,payment_term,deposit_required,deposit_status,status,channel,sales_channel,phone_hash,lookup_token_hash,utm_source,utm_medium,utm_campaign,created_at,updated_at)
 VALUES(?,?,'shopatboricart.com.ng','premium_bundle',?,?,?,?,?,?,?,?,?,?,?,?,0,'free_approved_bundle',?,'unpaid',?,?,?,'pending','online','native_form',?,?,?,?,?,?,?)`).bind(orderId,number,row.slug,'crm_native_'+row.slug,'native-'+req,name,ph,wa,email||null,canonicalState,city,address,item,offer.price,offer.price,paymentTerm,deposit,depositStatus,await digest(ph.replace(/\D/g,'')),await digest(crypto.randomUUID()+crypto.randomUUID()),safeUtm(body.utmSource),safeUtm(body.utmMedium),safeUtm(body.utmCampaign),stamp,stamp),
 db.prepare("INSERT INTO crm_order_workflows(order_id,stage,version,last_event_id,updated_at) VALUES(?,'pending',0,?,?)").bind(orderId,history,stamp),
 db.prepare("INSERT INTO crm_order_history(id,order_id,at,actor_email,actor_name,event_type,stage_to,payment_to,comment,version) VALUES(?,?,?,'native-order-form','Boricart order form','created','pending','unpaid',?,0)").bind(history,orderId,stamp,'New website order request. Confirm availability, address and payment arrangement before dispatch.'),
 db.prepare('INSERT INTO crm_native_requests(request_id,fingerprint,dedupe_key,order_id,event_id,slug,measurement_consent,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(req,fingerprint,dedupe,orderId,event,row.slug,consent?1:0,stamp)
 ]);
 }catch{
 const retry=await db.prepare('SELECT r.fingerprint,o.order_number FROM crm_native_requests r JOIN orders o ON o.id=r.order_id WHERE r.request_id=?').bind(req).first<{fingerprint:string;order_number:string}>();
 if(retry&&retry.fingerprint===fingerprint)return ok({ok:true,duplicate:true,orderNumber:retry.order_number});
 return fail(409,'Order could not be saved or is a recent duplicate. Please retry or contact support.');
 }
 return ok({ok:true,orderNumber:number,duplicate:false,measurement:consent&&row.pixel_id?{eventId:event,value:offer.price,pixelId:row.pixel_id,slug:row.slug}:null},201);
}
