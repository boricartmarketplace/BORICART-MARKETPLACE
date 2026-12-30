import type { D1LikeDatabase } from './d1-sqlite-adapter';
import {readDateRange} from './crm-date';
import {hasHrAccess} from './crm-hr';
import { NIGERIAN_STATES } from '../../src/constants/deliveryConstants';
type Actor={uid:string;email:string;role:string;displayName:string};
type Result={status:number;body:Record<string,unknown>};
type RecordRow=Record<string,unknown>;
const stages=['pending','needs_review','contacted','unreachable','confirmed','scheduled','dispatched','delivered','cancelled','failed','returned'] as const;
type Stage=typeof stages[number];
const closerStages:Stage[]=['pending','needs_review','contacted','unreachable','confirmed','scheduled','cancelled'];
const agentStages:Stage[]=['confirmed','scheduled','dispatched','delivered','failed','returned'];
const sources=['sniper','phone','whatsapp','website','walk_in'] as const;
const fail=(status:number,error:string,code='INVALID_REQUEST'):Result=>({status,body:{error,code}});
const ok=(body:Record<string,unknown>,status=200):Result=>({status,body});
const clean=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
const email=(v:unknown)=>clean(v,254).toLowerCase();
const validEmail=(v:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const uid=(prefix:string)=>prefix+'_'+crypto.randomUUID().replace(/-/g,'');
const now=()=>new Date().toISOString();
const iso=(v:unknown)=>{if(typeof v!=='string'||!v||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v))return null;const d=new Date(v);return Number.isNaN(d.valueOf())?null:d.toISOString()};
const amount=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100000000?v:null;
const phone=(v:unknown)=>{const t=clean(v,32).replace(/[\s()-]/g,'');return /^\+?\d{10,15}$/.test(t)?t:null};
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
const canonicalStage=(s:Stage)=>s==='needs_review'||s==='contacted'||s==='unreachable'||s==='failed'?'pending':s==='scheduled'?'confirmed':s;
const transition:Record<Stage,Stage[]>={
 pending:['needs_review','contacted','unreachable','confirmed','cancelled'],
 needs_review:['pending','contacted','confirmed','cancelled'],
 contacted:['pending','unreachable','confirmed','scheduled','cancelled'],
 unreachable:['contacted','confirmed','scheduled','cancelled'],
 confirmed:['scheduled','dispatched','cancelled','contacted'],
 scheduled:['confirmed','dispatched','cancelled','unreachable'],
 dispatched:['delivered','failed','returned'],
 delivered:['returned'],
 failed:['scheduled','dispatched','cancelled','returned'],
 returned:[],cancelled:[]
};
export async function hasCrmWorkflow(db:D1LikeDatabase){const r=await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('orders','staff_admins','crm_staff','crm_order_workflows','crm_order_history')").first<{n:number}>();return r?.n===5}
const summarySelect=`SELECT o.id,o.order_number,o.external_order_id,o.customer_name,o.phone,o.whatsapp_number,o.email,o.state,o.city,o.delivery_address,o.items_json,o.total_amount,o.delivery_fee,o.payment_status,o.created_at,
 COALESCE(w.stage,o.status) AS stage,w.closer_email,w.agent_email,w.next_followup_at,COALESCE(w.version,0) AS version,
 COALESCE(w.updated_at,o.updated_at) AS updated_at,o.crm_source_tag,
 (SELECT h.comment FROM crm_order_history h WHERE h.order_id=o.id AND length(h.comment)>0 ORDER BY h.version DESC LIMIT 1) AS latest_comment,
 (SELECT h.at FROM crm_order_history h WHERE h.order_id=o.id AND length(h.comment)>0 ORDER BY h.version DESC LIMIT 1) AS latest_comment_at,
 (SELECT h.actor_name FROM crm_order_history h WHERE h.order_id=o.id AND length(h.comment)>0 ORDER BY h.version DESC LIMIT 1) AS latest_comment_by
 FROM orders o LEFT JOIN crm_order_workflows w ON w.order_id=o.id`;
async function activeMember(db:D1LikeDatabase,e:string,role?:string){
 const r=await db.prepare("SELECT c.email,c.workflow_role,s.display_name FROM crm_staff c JOIN staff_admins s ON s.email=c.email WHERE c.email=? AND s.status='active' AND s.role='order_dispatcher'").bind(e).first<{email:string;workflow_role:string;display_name:string}>();
 return r&&(!role||r.workflow_role===role)?r:null
}
async function history(db:D1LikeDatabase,id:string){return (await db.prepare("SELECT id,at,actor_name,event_type,stage_from,stage_to,payment_from,payment_to,closer_email,agent_email,comment,version FROM crm_order_history WHERE order_id=? ORDER BY version DESC LIMIT 200").bind(id).all()).results}
export async function handleCrmWorkflowRoute(db:D1LikeDatabase,actor:Actor,method:string,path:string,url:URL,body:RecordRow|null):Promise<Result>{
 if(!await hasCrmWorkflow(db))return fail(503,'CRM workflow migration is required. No orders were changed.','CRM_NOT_CONFIGURED');
 const owner=actor.role==='overall_admin';
 const hr=!owner&&await hasHrAccess(db,actor.email);
 const member=owner||hr?null:await activeMember(db,actor.email);
 if(!owner&&!hr&&!member)return fail(403,'Only authorized CRM staff may access orders.','FORBIDDEN');
 const sales=member?.workflow_role==='closer';
 const assignedField=sales?'closer_email':'agent_email'; // fixed allowlist, never user-controlled
 const scope=owner||hr?'':sales?'(w.closer_email=? OR w.closer_email IS NULL)':'w.agent_email=?';
 const masked=(row:any)=>hr||sales&&!row.closer_email;
 const present=(row:any)=>masked(row)?{...row,phone:'',whatsapp_number:null,email:null,delivery_address:'',latest_comment:sales?null:row.latest_comment,latest_comment_at:sales?null:row.latest_comment_at,latest_comment_by:sales?null:row.latest_comment_by}:row;
 const base='/api/admin/crm';
 if(method==='GET'&&path===base+'/staff'){
   if(!owner)return fail(403,'Only the owner may manage staff.','FORBIDDEN');
   const r=await db.prepare("SELECT c.email,c.workflow_role,s.display_name,s.status FROM crm_staff c JOIN staff_admins s ON s.email=c.email ORDER BY s.display_name,c.email").all();
   return ok({staff:r.results});
 }
 if(method==='POST'&&path===base+'/staff'){
   if(!owner)return fail(403,'Only the owner may authorize staff.','FORBIDDEN');
   const e=email(body?.email),name=clean(body?.name,100),role=clean(body?.role,25);
   if(!validEmail(e)||!name||!['closer','delivery_agent'].includes(role))return fail(400,'Enter a valid staff email, name and operational role.');
   if(e===actor.email)return fail(409,'The owner already has full access.');
   if(await hasHrAccess(db,e))return fail(409,'This account is HR. Use Staff & HR to change its role.');
   const existing=await db.prepare('SELECT role,status FROM staff_admins WHERE email=?').bind(e).first<{role:string;status:string}>();
   if(existing&&existing.role!=='order_dispatcher')return fail(409,'This email already has a different staff role.');
   if(existing&&existing.status!=='active')return fail(409,'This staff account is suspended. Review its status before granting CRM access.');
   const prev=await db.prepare('SELECT workflow_role FROM crm_staff WHERE email=?').bind(e).first<{workflow_role:string}>();
   if(prev&&prev.workflow_role!==role)return fail(409,'Reassign existing orders and review staff permissions before changing roles.');
   const stamp=now();
   await db.batch([
    db.prepare("INSERT INTO staff_admins(email,role,status,display_name,updated_at) VALUES(?,'order_dispatcher','active',?,?) ON CONFLICT(email) DO UPDATE SET display_name=excluded.display_name, updated_at=excluded.updated_at WHERE staff_admins.role='order_dispatcher' AND staff_admins.status='active'").bind(e,name,stamp),
    db.prepare("INSERT INTO crm_staff(email,workflow_role,updated_at) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET updated_at=excluded.updated_at WHERE crm_staff.workflow_role=excluded.workflow_role").bind(e,role,stamp)
   ]);
   return ok({ok:true,email:e,role},201)
 }
 if(method==='GET'&&path===base+'/orders'){
   const params:unknown[]=[];const where:string[]=[];
   if(scope){where.push(scope);params.push(actor.email)}
   const range=readDateRange(url);if(!range)return fail(400,'Choose a valid date range.');
   if(url.searchParams.has('from')||url.searchParams.has('to')){where.push("date(o.created_at,'+1 hour') BETWEEN ? AND ?");params.push(range.from,range.to)}
   const paymentFilter=url.searchParams.get('payment');if(paymentFilter){if(!['paid','unpaid'].includes(paymentFilter))return fail(400,'Invalid payment filter.');where.push('o.payment_status=?');params.push(paymentFilter)}
   const stage=url.searchParams.get('status');if(stage){if(!stages.includes(stage as Stage))return fail(400,'Invalid status filter.');where.push('COALESCE(w.stage,o.status)=?');params.push(stage)}
   const q=clean(url.searchParams.get('q'),100);if(q){
     const pattern='%'+q.replace(/[\\%_]/g,'\\$&')+'%';
     const esc=" LIKE ? ESCAPE '\\'";
     const fields=['o.order_number','o.customer_name','o.external_order_id','o.state'];
     const search=fields.map(f=>f+esc);params.push(...fields.map(()=>pattern));
     if(!hr){search.push(sales?'(w.closer_email=? AND o.phone'+esc+')':'o.phone'+esc);if(sales)params.push(actor.email);params.push(pattern)}
     where.push('('+search.join(' OR ')+')');
   }
   const predicate=where.length?' WHERE '+where.join(' AND '):'';
   const page=Math.min(100000,Math.max(1,Number.parseInt(url.searchParams.get('page')||'1',10)||1));
   const count=await db.prepare('SELECT count(*) AS n FROM orders o LEFT JOIN crm_order_workflows w ON w.order_id=o.id'+predicate).bind(...params).first<{n:number}>();
   const rows=await db.prepare(summarySelect+predicate+' ORDER BY o.created_at DESC,o.id DESC LIMIT 50 OFFSET ?').bind(...params,(page-1)*50).all();
   return ok({orders:rows.results.map(present),total:count?.n||0,page,viewer:owner?'owner':hr?'hr':member!.workflow_role})
 }
 if(method==='POST'&&path===base+'/orders'){
   if(!owner)return fail(403,'Only the owner may create/import orders.','FORBIDDEN');
   if(!body)return fail(400,'Invalid JSON.');
   const requestId=clean(body.requestId,100);
   const source=clean(body.source,25);
   const ext=clean(body.externalOrderId,100);
   const name=clean(body.customerName,120),ph=phone(body.phone),wa=body.whatsapp?phone(body.whatsapp):null,customerEmail=clean(body.customerEmail,254)||null;
   const initialStage=(source==='sniper'?(body.initialStage||'pending'):'pending') as Stage;
   if(!['pending','needs_review','cancelled'].includes(initialStage)||body.initialPaymentStatus&&body.initialPaymentStatus!=='unpaid')return fail(400,'Imported paid or advanced orders require individual review.');
   const state=clean(body.state,80),city=clean(body.city,100),address=clean(body.address,500);
   const product=clean(body.product,150),pkg=clean(body.package,150);
   const quantity=amount(body.quantity),total=amount(body.totalAmount),delivery=amount(body.deliveryFee??0);
   const created=body.orderDate?iso(body.orderDate):now();
   if(!/^[a-zA-Z0-9_-]{12,100}$/.test(requestId)||!sources.includes(source as any)||source==='sniper'&&!ext||!name||!ph||body.whatsapp&&!wa||!state||!NIGERIAN_STATES.some(s=>s.toLowerCase()===state.toLowerCase())||address.length<3||!product||!pkg||quantity===null||quantity<1||quantity>10000||total===null||total<1||delivery===null||delivery>total||!created||Date.parse(created)>Date.now()+300000)return fail(400,'Check source, order reference, customer, state, address, quantity and naira amounts. Sniper imports require the original order ID.');
   const src=source==='sniper'?'sniper.ng':'boricart.com.ng',key=source==='sniper'?'crm-sniper-'+ext:'crm-manual-'+requestId;
   const duplicate=await db.prepare('SELECT id,order_number FROM orders WHERE source_domain=? AND (idempotency_key=? OR (? IS NOT NULL AND external_order_id=?))').bind(src,key,ext||null,ext||null).first();
   if(duplicate)return ok({ok:true,duplicate:true,order:duplicate});
   const id=uid('ord'),number='BC-'+crypto.randomUUID().slice(0,8).toUpperCase(),stamp=now(),eventId=uid('ev');
   const item=JSON.stringify([{productName:product,packageTitle:pkg,units:quantity,quantity:1,price:total-delivery}]);
   const comment=clean(body.comment,2000);
   try {
     await db.batch([
      db.prepare(`INSERT INTO orders(id,order_number,source_domain,offer_type,crm_source_tag,external_order_id,idempotency_key,customer_name,phone,whatsapp_number,email,state,city,delivery_address,items_json,subtotal,delivery_fee,delivery_mode,total_amount,payment_status,status,channel,sales_channel,phone_hash,lookup_token_hash,created_at,updated_at) VALUES(?,?,?,'offline',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'unpaid',?,?,?,?,?,?,?)`).bind(id,number,src,'crm_'+source,ext||null,key,name,ph,wa,customerEmail,state,city,address,item,total-delivery,delivery,delivery===0?'free_approved_bundle':'flat_5000',total,canonicalStage(initialStage),source==='walk_in'?'offline':'online',source,await hash(ph.replace(/\D/g,'')),await hash(crypto.randomUUID()+crypto.randomUUID()),created,stamp),
      db.prepare("INSERT INTO crm_order_workflows(order_id,stage,version,last_event_id,updated_at) VALUES(?,?,0,?,?)").bind(id,initialStage,eventId,stamp),
      db.prepare("INSERT INTO crm_order_history(id,order_id,at,actor_email,actor_name,event_type,stage_to,payment_to,comment,version) VALUES(?,?,?,?,?,? ,?,'unpaid',?,0)").bind(eventId,id,stamp,actor.email,actor.displayName,source==='sniper'?'imported':'created',initialStage,comment)
     ]);
   } catch(err){
     const replay=await db.prepare('SELECT id,order_number FROM orders WHERE source_domain=? AND idempotency_key=?').bind(src,key).first();
     if(replay)return ok({ok:true,duplicate:true,order:replay});
     throw err;
   }
   return ok({ok:true,id,orderNumber:number},201)
 }
 const match=path.match(/^\/api\/admin\/crm\/orders\/([a-zA-Z0-9_-]{1,100})$/);
 if(!match)return fail(404,'CRM route not found.','NOT_FOUND');
 const id=match[1];
 const old=await db.prepare(summarySelect+' WHERE o.id=?'+(scope?' AND '+scope:'')).bind(...(scope?[id,actor.email]:[id])).first<any>();
 if(!old)return fail(404,'Order not found or not assigned to you.','NOT_FOUND');
 if(method==='GET')return ok({order:present(old),history:sales&&!old.closer_email?[]:await history(db,id)});
 if(method!=='PATCH'||!body)return fail(400,'Invalid order update.');
 if(hr&&Object.keys(body).some(k=>!['expectedVersion','comment'].includes(k)))return fail(403,'HR may add comments only. Order status, payments and assignments cannot be changed.','FORBIDDEN');
 const oldStage=old.stage as Stage,stage=(body.stage??oldStage) as Stage;
 const version=body.expectedVersion;
 const claim=body.claim===true;
 if(claim&&(!sales||old.closer_email||['cancelled','returned','delivered'].includes(oldStage)))return fail(409,'This order is no longer available to claim. Refresh the queue.','CLAIM_UNAVAILABLE');
 if(claim&&Object.keys(body).some(k=>!['expectedVersion','claim'].includes(k)))return fail(400,'Claim the order before making additional updates.');
 if(sales&&!old.closer_email&&!claim)return fail(403,'Claim this order before updating it.','CLAIM_REQUIRED');
 const comment=claim?'Order claimed by sales closer.':clean(body.comment,2000);
 if(hr&&!comment)return fail(400,'Enter a comment before saving.');
 if(!stages.includes(stage)||typeof version!=='number'||!Number.isInteger(version)||version!==old.version)return fail(409,'The order has changed. Refresh and try again.','VERSION_CONFLICT');
 if(stage!==oldStage&&!transition[oldStage]?.includes(stage))return fail(409,'That status transition is not allowed. Review the order history.');
 if(!owner&&stage!==oldStage&&!(member!.workflow_role==='closer'?closerStages:agentStages).includes(stage))return fail(403,'Your role cannot set this status.','FORBIDDEN');
 if(!owner&&('closerEmail' in body||'agentEmail' in body||'paymentStatus' in body))return fail(403,'Only the owner can change staff or payment status.','FORBIDDEN');
 const closer=claim?actor.email:'closerEmail' in body?(email(body.closerEmail)||null):old.closer_email;
 const agent='agentEmail' in body?(email(body.agentEmail)||null):old.agent_email;
 const payment=body.paymentStatus??old.payment_status;
 if(!['paid','unpaid'].includes(payment))return fail(400,'Invalid payment status.');
 if(owner&&closer&&closer!==old.closer_email&&!await activeMember(db,closer,'closer'))return fail(400,'Select an active closer.');
 if(owner&&agent&&agent!==old.agent_email&&!await activeMember(db,agent,'delivery_agent'))return fail(400,'Select an active delivery agent.');
 if(payment!==old.payment_status&&payment==='paid'&&stage!=='delivered')return fail(409,'Mark payment received only after delivery is confirmed.');
 const due='nextFollowupAt' in body?(body.nextFollowupAt===null?null:iso(body.nextFollowupAt)):old.next_followup_at;
 if('nextFollowupAt' in body&&body.nextFollowupAt!==null&&!due)return fail(400,'Invalid follow-up time.');
 const changed=stage!==oldStage||payment!==old.payment_status||closer!==old.closer_email||agent!==old.agent_email||due!==old.next_followup_at;
 if(!changed&&!comment)return fail(400,'Add a comment or change order details.');
 if((stage!==oldStage&&['cancelled','returned','failed'].includes(stage)||payment!==old.payment_status)&&!comment)return fail(400,'Add a reason or payment confirmation comment.');
 const stamp=now(),eventId=uid('ev'),nextVersion=version+1;
 const guard=owner?'':hr?" AND EXISTS(SELECT 1 FROM crm_hr_staff h JOIN staff_admins s ON s.email=h.email WHERE h.email=? AND s.status='active' AND s.role='order_dispatcher')":claim?' AND closer_email IS NULL':' AND '+assignedField+'=?';
 const args:unknown[]=[stage,closer,agent,due,nextVersion,eventId,stamp,id,version];if(!owner&&!claim)args.push(actor.email);
 const result=await db.batch([
  db.prepare("INSERT OR IGNORE INTO crm_order_workflows(order_id,stage,version,updated_at) SELECT id,status,0,updated_at FROM orders WHERE id=?").bind(id),
  db.prepare('UPDATE crm_order_workflows SET stage=?,closer_email=?,agent_email=?,next_followup_at=?,version=?,last_event_id=?,updated_at=? WHERE order_id=? AND version=?'+guard).bind(...args),
  hr?db.prepare('UPDATE orders SET updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM crm_order_workflows WHERE order_id=? AND last_event_id=?)').bind(stamp,id,id,eventId):db.prepare('UPDATE orders SET status=?,payment_status=?,recognized_revenue=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM crm_order_workflows WHERE order_id=? AND last_event_id=?)').bind(canonicalStage(stage),payment,payment==='paid'?old.total_amount:0,stamp,id,id,eventId),
  db.prepare(`INSERT INTO crm_order_history(id,order_id,at,actor_email,actor_name,event_type,stage_from,stage_to,payment_from,payment_to,closer_email,agent_email,comment,version)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM crm_order_workflows WHERE order_id=? AND last_event_id=?`).bind(eventId,id,stamp,actor.email,actor.displayName,changed?'updated':'comment',oldStage,stage,old.payment_status,payment,closer,agent,comment,nextVersion,id,eventId)
 ]);
 if(result[1].meta.changes!==1)return fail(409,'The order changed or is no longer assigned to you. Refresh.','VERSION_CONFLICT');
 return ok({ok:true,id,version:nextVersion,stage,history:await history(db,id)})
}
