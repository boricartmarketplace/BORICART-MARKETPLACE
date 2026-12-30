import type {D1LikeDatabase} from './d1-sqlite-adapter';
type Actor={email:string;role:string;displayName:string};
type Result={status:number;body:Record<string,unknown>};
const ok=(body:Record<string,unknown>,status=200):Result=>({status,body});const fail=(status:number,error:string):Result=>({status,body:{error}});
const clean=(v:unknown,n:number)=>typeof v==='string'?v.trim().slice(0,n):'';
const base='/api/admin/crm/staff-management';
export async function hasHrAccess(db:D1LikeDatabase|undefined,email:string){
 if(!db)return false;
 try{return !!(await db.prepare("SELECT h.email FROM crm_hr_staff h JOIN staff_admins s ON s.email=h.email WHERE h.email=? AND s.status='active' AND s.role='order_dispatcher'").bind(email).first());}catch{return false}
}
export async function handleCrmHr(db:D1LikeDatabase,actor:Actor,ownerEmail:string,method:string,path:string,body:Record<string,unknown>|null):Promise<Result>{
 const owner=actor.email===ownerEmail&&actor.role==='overall_admin';
 if(!owner&&!await hasHrAccess(db,actor.email))return fail(403,'HR or root owner access required.');
 if(method==='GET'&&path===base){
  const staff=await db.prepare(`SELECT s.email,s.display_name,s.status,s.updated_at,CASE WHEN s.role='overall_admin' THEN 'owner' WHEN h.email IS NOT NULL THEN 'hr' WHEN c.email IS NOT NULL THEN c.workflow_role ELSE s.role END AS role FROM staff_admins s LEFT JOIN crm_hr_staff h ON h.email=s.email LEFT JOIN crm_staff c ON c.email=s.email WHERE s.email<>? AND s.role<>'overall_admin' ORDER BY s.display_name,s.email`).bind(ownerEmail).all();
  const history=await db.prepare('SELECT staff_email,old_role,new_role,old_status,new_status,display_name,reason,actor_name,at FROM crm_staff_management_history ORDER BY at DESC LIMIT 100').all();
  return ok({staff:staff.results,history:history.results,viewer:owner?'owner':'hr'});
 }
 if(path!==base||!['POST','PATCH'].includes(method)||!body)return fail(404,'Staff management route not found.');
 const email=clean(body.email,254).toLowerCase(),name=clean(body.name,100),role=clean(body.role,30),status=clean(body.status,20),reason=clean(body.reason,300);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||name.length<2||!['closer','delivery_agent','hr'].includes(role)||!['active','suspended'].includes(status)||reason.length<3)return fail(400,'Enter a valid staff email, name, role, status and reason.');
 if(email===ownerEmail||!owner&&email===actor.email)return fail(403,'The owner and your own HR account cannot be changed here.');
 const existing=await db.prepare(`SELECT s.role AS base_role,s.status,s.display_name,s.updated_at,CASE WHEN h.email IS NOT NULL THEN 'hr' WHEN c.email IS NOT NULL THEN c.workflow_role ELSE s.role END AS crm_role FROM staff_admins s LEFT JOIN crm_hr_staff h ON h.email=s.email LEFT JOIN crm_staff c ON c.email=s.email WHERE s.email=?`).bind(email).first<{base_role:string;status:string;display_name:string;updated_at:string;crm_role:string}>();
 if(existing?.base_role==='overall_admin')return fail(403,'Owner-level accounts cannot be managed by HR.');
 if(method==='POST'&&existing)return fail(409,'Staff already exists. Use Edit staff.');
 if(method==='PATCH'&&!existing)return fail(404,'Staff record not found.');
 if(existing&&body.expectedUpdatedAt!==existing.updated_at)return fail(409,'Staff changed. Refresh before editing.');
 if(existing&&existing.crm_role!==role){
  const assigned=await db.prepare('SELECT count(*) AS n FROM crm_order_workflows WHERE closer_email=? OR agent_email=?').bind(email,email).first<{n:number}>();
  const linked=await db.prepare('SELECT count(*) AS n FROM crm_stock_agents WHERE staff_email=?').bind(email).first<{n:number}>();
  if((assigned?.n||0)>0||(linked?.n||0)>0)return fail(409,'Reassign this staff member’s orders or linked stock location before changing their role. Suspension is still available.');
 }
 const stamp=new Date().toISOString(),event='staffev_'+crypto.randomUUID().replace(/-/g,'');
 const statements=[
  existing?db.prepare("UPDATE staff_admins SET role='order_dispatcher',display_name=?,status=?,updated_at=? WHERE email=? AND updated_at=? AND role<>'overall_admin'").bind(name,status,stamp,email,existing.updated_at):db.prepare("INSERT INTO staff_admins(email,role,status,display_name,updated_at) VALUES(?,'order_dispatcher',?,?,?)").bind(email,status,name,stamp)
 ];
 // Both mutations are guarded by the new unique timestamp; role changes cannot race.
 if(role==='hr'){
  statements.push(db.prepare('DELETE FROM crm_staff WHERE email=? AND EXISTS(SELECT 1 FROM staff_admins WHERE email=? AND updated_at=?)').bind(email,email,stamp));
  statements.push(db.prepare('INSERT OR IGNORE INTO crm_hr_staff(email,created_at,created_by) SELECT ?,?,? FROM staff_admins WHERE email=? AND updated_at=?').bind(email,stamp,actor.email,email,stamp));
 }else{
  statements.push(db.prepare('DELETE FROM crm_hr_staff WHERE email=? AND EXISTS(SELECT 1 FROM staff_admins WHERE email=? AND updated_at=?)').bind(email,email,stamp));
  statements.push(db.prepare("INSERT INTO crm_staff(email,workflow_role,updated_at) SELECT ?,?,? FROM staff_admins WHERE email=? AND updated_at=? ON CONFLICT(email) DO UPDATE SET workflow_role=excluded.workflow_role,updated_at=excluded.updated_at").bind(email,role,stamp,email,stamp));
 }
 statements.push(db.prepare('INSERT INTO crm_staff_management_history(id,staff_email,old_role,new_role,old_status,new_status,display_name,reason,actor_email,actor_name,at) SELECT ?,?,?,?,?,?,?,?,?,?,? FROM staff_admins WHERE email=? AND updated_at=?').bind(event,email,existing?.crm_role||null,role,existing?.status||null,status,name,reason,actor.email,actor.displayName,stamp,email,stamp));
 try{const result=await db.batch(statements);if(result[0].meta.changes!==1||result[result.length-1].meta.changes!==1)return fail(409,'Staff record changed. Refresh and retry.')}catch(e){return fail(409,'Staff change could not be saved. Check existing assignments.')}
 return ok({ok:true},existing?200:201);
}
