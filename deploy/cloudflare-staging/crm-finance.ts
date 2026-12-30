import type {D1LikeDatabase} from './d1-sqlite-adapter';
import {readDateRange,validDate,watToday} from './crm-date';
type Actor={uid:string;email:string;role:string;displayName:string};
type Result={status:number;body:Record<string,unknown>};
const categories=['product','delivery','packaging','advertising','refund','other'] as const;
const s=(v:unknown,n:number)=>typeof v==='string'?v.trim().slice(0,n):'';
const fail=(status:number,error:string):Result=>({status,body:{error}});
const ok=(body:Record<string,unknown>,status=200):Result=>({status,body});
const base='/api/admin/crm/finance';
export async function handleCrmFinance(db:D1LikeDatabase,actor:Actor,method:string,path:string,url:URL,body:Record<string,unknown>|null):Promise<Result>{
 // The Worker has already verified the cryptographic token AND exact owner email.
 // No client roles or staff-provided input grants finance privileges.
 if(actor.role!=='overall_admin')return fail(403,'Owner access required.');
 const table=await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='crm_expenses'").first<{n:number}>();
 if(!table?.n)return fail(503,'Finance migration required. No data was changed.');
 if(method==='GET'&&path===base){
  const range=readDateRange(url);if(!range)return fail(400,'Choose a valid date range.');
  const {from,to}=range;
  const page=Math.max(1,Math.min(100000,Number.parseInt(url.searchParams.get('page')||'1',10)||1));
  const state="COALESCE(w.stage,o.status)";
  const orderDate="date(o.created_at,'+1 hour')";
  const [orderResult,collectionResult,expenseResult,expenseCount,expenses,undated,productResult]=await Promise.all([
    db.prepare(`SELECT count(*) AS orders,COALESCE(sum(CASE WHEN ${state} NOT IN ('cancelled','returned','failed') THEN o.total_amount ELSE 0 END),0) AS order_value,
    COALESCE(sum(CASE WHEN o.payment_status='unpaid' AND ${state} NOT IN ('cancelled','returned','failed') THEN o.total_amount ELSE 0 END),0) AS outstanding,
    COALESCE(sum(CASE WHEN ${state}='delivered' AND o.payment_status='unpaid' THEN o.total_amount ELSE 0 END),0) AS delivered_unpaid,
    COALESCE(sum(CASE WHEN ${state}='delivered' THEN 1 ELSE 0 END),0) AS delivered,
    COALESCE(sum(CASE WHEN ${state} IN ('cancelled','returned','failed') THEN 1 ELSE 0 END),0) AS closed
    FROM orders o LEFT JOIN crm_order_workflows w ON w.order_id=o.id WHERE ${orderDate} BETWEEN ? AND ?`).bind(from,to).first<Record<string,number>>(),
    db.prepare(`WITH received AS (SELECT o.id,o.total_amount,(SELECT max(h.at) FROM crm_order_history h WHERE h.order_id=o.id AND h.payment_to='paid' AND COALESCE(h.payment_from,'')!='paid') AS paid_at FROM orders o WHERE o.payment_status='paid') SELECT count(*) AS paid_orders,COALESCE(sum(total_amount),0) AS collected FROM received WHERE date(paid_at,'+1 hour') BETWEEN ? AND ?`).bind(from,to).first<Record<string,number>>(),
    db.prepare("SELECT category,COUNT(*) AS entries,SUM(amount_kobo) AS amount_kobo FROM crm_expenses WHERE voided_at IS NULL AND expense_date BETWEEN ? AND ? GROUP BY category ORDER BY category").bind(from,to).all<{category:string;entries:number;amount_kobo:number}>(),
    db.prepare("SELECT count(*) AS n FROM crm_expenses WHERE expense_date BETWEEN ? AND ?").bind(from,to).first<{n:number}>(),
    db.prepare(`SELECT e.id,e.expense_date,e.category,e.amount_kobo,e.product,e.description,e.recorded_at,e.recorded_by,e.voided_at,e.void_reason,o.order_number,o.external_order_id
      FROM crm_expenses e LEFT JOIN orders o ON o.id=e.order_id WHERE e.expense_date BETWEEN ? AND ? ORDER BY e.expense_date DESC,e.recorded_at DESC LIMIT 50 OFFSET ?`).bind(from,to,(page-1)*50).all(),
    db.prepare("SELECT count(*) AS n FROM orders o WHERE payment_status='paid' AND NOT EXISTS(SELECT 1 FROM crm_order_history h WHERE h.order_id=o.id AND h.payment_to='paid' AND COALESCE(h.payment_from,'')!='paid')").first<{n:number}>(),
    db.prepare(`SELECT COALESCE(CASE WHEN json_valid(o.items_json) THEN json_extract(o.items_json,'$[0].productName') END,'Unclassified') AS product,
     count(*) AS orders,COALESCE(sum(CASE WHEN ${state} NOT IN ('cancelled','returned','failed') THEN o.total_amount ELSE 0 END),0) AS value
     FROM orders o LEFT JOIN crm_order_workflows w ON w.order_id=o.id WHERE ${orderDate} BETWEEN ? AND ? GROUP BY product ORDER BY value DESC LIMIT 100`).bind(from,to).all()
  ]);
  const totalExpenseKobo=expenseResult.results.reduce((a,r)=>a+Number(r.amount_kobo||0),0);
  const collectionsKobo=100*Number(collectionResult?.collected||0);
  return ok({from,to,orders:orderResult,collections:collectionResult,expenseByCategory:expenseResult.results,totalExpenseKobo,netRecordedKobo:collectionsKobo-totalExpenseKobo,expenses:expenses.results,expenseCount:expenseCount?.n||0,page,undatedPaidCount:undated?.n||0,products:productResult.results});
 }
 if(method==='POST'&&path===base+'/expenses'){
  if(!body)return fail(400,'Invalid expense details.');
  const requestId=s(body.requestId,100),date=s(body.expenseDate,10),category=s(body.category,30),description=s(body.description,300),product=s(body.product,120),orderRef=s(body.orderRef,100),amount=body.amountKobo;
  if(!/^[a-zA-Z0-9_-]{12,100}$/.test(requestId)||!validDate(date)||date>watToday()||!categories.includes(category as any)||typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<=0||amount>100000000000||!description)return fail(400,'Enter a valid date, category, positive amount and description.');
  const previous=await db.prepare("SELECT id FROM crm_expenses WHERE request_id=?").bind(requestId).first<{id:string}>();if(previous)return ok({id:previous.id,duplicate:true});
  let orderId=null;
  if(orderRef){const order=await db.prepare("SELECT id FROM orders WHERE external_order_id=? OR order_number=? OR id=? LIMIT 1").bind(orderRef,orderRef,orderRef).first<{id:string}>();if(!order)return fail(400,'No order found for that reference.');orderId=order.id}
  const id='exp_'+crypto.randomUUID().replace(/-/g,''),stamp=new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO crm_expenses(id,request_id,expense_date,category,amount_kobo,product,order_id,description,recorded_at,recorded_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,requestId,date,category,amount,product,orderId,description,stamp,actor.email).run();
  const row=await db.prepare("SELECT id FROM crm_expenses WHERE request_id=?").bind(requestId).first<{id:string}>();
  return ok({id:row?.id,duplicate:row?.id!==id},row?.id===id?201:200);
 }
 const match=path.match(/^\/api\/admin\/crm\/finance\/expenses\/(exp_[a-f0-9]{32})$/);
 if(method==='PATCH'&&match){
  const reason=s(body?.reason,300);if(!reason)return fail(400,'Enter a reason for voiding this expense.');
  const result=await db.prepare("UPDATE crm_expenses SET voided_at=?,voided_by=?,void_reason=? WHERE id=? AND voided_at IS NULL").bind(new Date().toISOString(),actor.email,reason,match[1]).run();
  if(!result.meta.changes)return fail(409,'Expense is missing or already voided.');
  return ok({ok:true});
 }
 return fail(404,'Finance route not found.');
}
