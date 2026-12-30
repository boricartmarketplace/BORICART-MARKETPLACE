import type {D1LikeDatabase} from './d1-sqlite-adapter';
import {NIGERIAN_STATES} from '../../src/constants/deliveryConstants';
type Actor={email:string;displayName:string;role:string};
type Result={status:number;body:Record<string,unknown>};
const ok=(body:Record<string,unknown>,status=200):Result=>({status,body});const fail=(status:number,error:string):Result=>({status,body:{error}});
const clean=(v:unknown,n:number)=>typeof v==='string'?v.trim().slice(0,n):'';
const id=(p:string)=>p+'_'+crypto.randomUUID().replace(/-/g,'');
const base='/api/admin/crm/inventory';
// Available,reserved,incoming,dispatched,delivered,returned-to-hub,damaged.
const movements:Record<string,[number,number,number,number,number,number,number]>={
 opening_stock:[1,0,0,0,0,0,0],stock_sent:[0,0,1,0,0,0,0],stock_received:[1,0,-1,0,0,0,0],transfer_cancel:[0,0,-1,0,0,0,0],
 reserve:[-1,1,0,0,0,0,0],release_reservation:[1,-1,0,0,0,0,0],dispatch:[0,-1,0,1,0,0,0],dispatch_direct:[-1,0,0,1,0,0,0],
 delivered:[0,0,0,-1,1,0,0],customer_return:[1,0,0,-1,0,0,0],return_after_delivery:[1,0,0,0,-1,0,0],
 hub_return:[-1,0,0,0,0,1,0],damaged:[-1,0,0,0,0,0,1],correction_in:[1,0,0,0,0,0,0],correction_out:[-1,0,0,0,0,0,0]
};
export async function handleCrmStock(db:D1LikeDatabase,actor:Actor,method:string,path:string,url:URL,body:Record<string,unknown>|null):Promise<Result>{
 if(actor.role!=='overall_admin')return fail(403,'Owner access required.');
 const ready=await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('crm_stock_agents','crm_stock_products','crm_stock_balances','crm_stock_movements')").first<{n:number}>();
 if(ready?.n!==4)return fail(503,'Stock migration required. No stock was changed.');
 if(method==='GET'&&path===base){
  const q=url.searchParams.get('agent')||'',p=url.searchParams.get('product')||'',page=Math.max(1,Math.min(10000,Number.parseInt(url.searchParams.get('page')||'1',10)||1));
  const [agents,products,balances,history,count]=await Promise.all([
   db.prepare('SELECT * FROM crm_stock_agents ORDER BY state,city,name').all(),
   db.prepare('SELECT * FROM crm_stock_products ORDER BY name').all(),
   db.prepare('SELECT b.*,a.name AS agent_name,a.state,a.city,p.name AS product_name,p.unit FROM crm_stock_balances b JOIN crm_stock_agents a ON a.id=b.agent_id JOIN crm_stock_products p ON p.id=b.product_id WHERE (?=\'\' OR b.agent_id=?) AND (?=\'\' OR b.product_id=?) ORDER BY a.state,a.city,a.name,p.name').bind(q,q,p,p).all(),
   db.prepare('SELECT m.*,a.name AS agent_name,p.name AS product_name,p.unit,o.order_number,o.external_order_id FROM crm_stock_movements m JOIN crm_stock_agents a ON a.id=m.agent_id JOIN crm_stock_products p ON p.id=m.product_id LEFT JOIN orders o ON o.id=m.order_id WHERE (?=\'\' OR m.agent_id=?) AND (?=\'\' OR m.product_id=?) ORDER BY m.at DESC,m.id DESC LIMIT 50 OFFSET ?').bind(q,q,p,p,(page-1)*50).all(),
   db.prepare('SELECT count(*) AS n FROM crm_stock_movements WHERE (?=\'\' OR agent_id=?) AND (?=\'\' OR product_id=?)').bind(q,q,p,p).first<{n:number}>()
  ]);
  return ok({agents:agents.results,products:products.results,balances:balances.results,movements:history.results,movementCount:count?.n||0,page});
 }
 if(!body)return fail(400,'Invalid details.');
 if(method==='POST'&&path===base+'/agents'){
  const name=clean(body.name,120),state=clean(body.state,60),city=clean(body.city,100),phone=clean(body.phone,32),email=clean(body.staffEmail,254).toLowerCase();
  if(name.length<2||!NIGERIAN_STATES.includes(state)||city.length<2||phone&&!/^\+?[\d\s()-]{7,24}$/.test(phone))return fail(400,'Enter a valid agent name, city and state.');
  if(email){const approv=await db.prepare("SELECT c.email FROM crm_staff c JOIN staff_admins s ON s.email=c.email WHERE c.email=? AND c.workflow_role='delivery_agent' AND s.status='active'").bind(email).first();if(!approv)return fail(400,'Select an existing approved delivery agent email, or leave blank.');if(await db.prepare('SELECT id FROM crm_stock_agents WHERE staff_email=?').bind(email).first())return fail(409,'This staff email is already linked to a stock location.')}
  const existing=await db.prepare('SELECT id FROM crm_stock_agents WHERE lower(name)=lower(?) AND state=? AND lower(city)=lower(?)').bind(name,state,city).first<{id:string}>();if(existing)return ok({ok:true,duplicate:true,id:existing.id});
  const agentId=id('agt');await db.prepare('INSERT INTO crm_stock_agents(id,name,state,city,phone,staff_email,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)').bind(agentId,name,state,city,phone,email||null,new Date().toISOString(),actor.email).run();return ok({ok:true,id:agentId},201);
 }
 if(method==='PATCH'&&path===base+'/agents'){
  const agentId=clean(body.agentId,100),name=clean(body.name,120),state=clean(body.state,60),city=clean(body.city,100),phone=clean(body.phone,32),email=clean(body.staffEmail,254).toLowerCase();
  if(!agentId||name.length<2||!NIGERIAN_STATES.includes(state)||city.length<2||phone&&!/^\+?[\d\s()-]{7,24}$/.test(phone))return fail(400,'Enter valid agent details.');
  if(email){const approved=await db.prepare("SELECT c.email FROM crm_staff c JOIN staff_admins s ON s.email=c.email WHERE c.email=? AND c.workflow_role='delivery_agent' AND s.status='active'").bind(email).first();if(!approved)return fail(400,'Select an approved delivery agent email, or leave blank.');if(await db.prepare('SELECT id FROM crm_stock_agents WHERE staff_email=? AND id<>?').bind(email,agentId).first())return fail(409,'Staff email already linked elsewhere.')}
  const r=await db.prepare('UPDATE crm_stock_agents SET name=?,state=?,city=?,phone=?,staff_email=? WHERE id=?').bind(name,state,city,phone,email||null,agentId).run();return r.meta.changes===1?ok({ok:true}):fail(404,'Agent not found.');
 }
 if(method==='POST'&&path===base+'/products'){
  const name=clean(body.name,150),unit=clean(body.unit,30);if(name.length<2||unit.length<1)return fail(400,'Enter product name and physical unit, e.g. packs, tubes, pieces.');
  const existing=await db.prepare('SELECT id FROM crm_stock_products WHERE lower(name)=lower(?)').bind(name).first<{id:string}>();if(existing)return ok({ok:true,duplicate:true,id:existing.id});
  const productId=id('sku');await db.prepare('INSERT INTO crm_stock_products(id,name,unit,created_at) VALUES(?,?,?,?)').bind(productId,name,unit,new Date().toISOString()).run();return ok({ok:true,id:productId},201);
 }
 if(method==='POST'&&path===base+'/movements'){
  const agent=clean(body.agentId,100),product=clean(body.productId,100),kind=clean(body.kind,50),comment=clean(body.comment,400),requestId=clean(body.requestId,100),ref=clean(body.orderRef,100),q=body.quantity,v=body.expectedVersion;
  if(!movements[kind]||typeof q!=='number'||!Number.isSafeInteger(q)||q<1||q>1000000||typeof v!=='number'||!Number.isInteger(v)||v<0||!/^[a-zA-Z0-9_-]{20,100}$/.test(requestId)||comment.length<3)return fail(400,'Enter a valid movement, positive whole quantity and reason/reference.');
  const replay=await db.prepare('SELECT id FROM crm_stock_movements WHERE request_id=?').bind(requestId).first<{id:string}>();if(replay)return ok({ok:true,duplicate:true,id:replay.id});
  if(!await db.prepare('SELECT id FROM crm_stock_agents WHERE id=?').bind(agent).first()||!await db.prepare('SELECT id FROM crm_stock_products WHERE id=?').bind(product).first())return fail(400,'Select an existing agent and product.');
  let orderId:string|null=null;if(ref){const o=await db.prepare('SELECT id FROM orders WHERE order_number=? OR external_order_id=? OR id=? LIMIT 1').bind(ref,ref,ref).first<{id:string}>();if(!o)return fail(400,'Order reference was not found.');orderId=o.id}
  const previous=await db.prepare('SELECT * FROM crm_stock_balances WHERE agent_id=? AND product_id=?').bind(agent,product).first<any>(),version=previous?.version||0;
  if(version!==v)return fail(409,'The stock balance changed. Refresh and retry.');
  const columns=['available','reserved','incoming','dispatched','delivered','returned_hub','damaged'];
  const values=movements[kind].map((d,i)=>Number(previous?.[columns[i]]||0)+d*q);
  if(values.some(n=>n<0||!Number.isSafeInteger(n)))return fail(409,'Insufficient quantity for this movement. Check the agent balance.');
  const movementId=id('mov'),stamp=new Date().toISOString();
  try{
  const result=await db.batch([
    db.prepare('INSERT OR IGNORE INTO crm_stock_balances(agent_id,product_id,updated_at) VALUES(?,?,?)').bind(agent,product,stamp),
    db.prepare('UPDATE crm_stock_balances SET available=?,reserved=?,incoming=?,dispatched=?,delivered=?,returned_hub=?,damaged=?,version=version+1,last_movement_id=?,updated_at=? WHERE agent_id=? AND product_id=? AND version=?').bind(...values,movementId,stamp,agent,product,version),
    db.prepare('INSERT INTO crm_stock_movements(id,request_id,agent_id,product_id,kind,quantity,order_id,comment,at,actor_email,actor_name,available_after,reserved_after,incoming_after,dispatched_after,version) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM crm_stock_balances WHERE agent_id=? AND product_id=? AND last_movement_id=?').bind(movementId,requestId,agent,product,kind,q,orderId,comment,stamp,actor.email,actor.displayName,...values.slice(0,4),version+1,agent,product,movementId)
  ]);
  if(result[1].meta.changes!==1||result[2].meta.changes!==1)return fail(409,'Stock changed before saving. Refresh and retry.');
  }catch(e){const retry=await db.prepare('SELECT id FROM crm_stock_movements WHERE request_id=?').bind(requestId).first<{id:string}>();if(retry)return ok({ok:true,duplicate:true,id:retry.id});throw e}
  return ok({ok:true,id:movementId},201);
 }
 return fail(404,'Stock route not found.');
}
