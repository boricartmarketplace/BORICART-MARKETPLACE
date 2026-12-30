export const CRM_CSV_FIELDS=['external_order_id','order_date','customer_name','phone','whatsapp','email','state','city','address','product','package','quantity','total_amount','delivery_fee','status','payment_status','comment'] as const;
export type CsvOrder=Record<typeof CRM_CSV_FIELDS[number],string>;
/** Strict CSV with quoted fields and multiline comments. No spreadsheet formulas are executed. */
export function parseCrmOrderCsv(text:string):CsvOrder[]{
 if(text.length>300_000)throw new Error('CSV is too large; import up to 200 orders at a time.');
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c;continue}
  if(c==='"'&&!field&&!closed){quoted=true;continue}
  if(c===','){row.push(field);field='';closed=false;continue}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(x=>x.trim()))rows.push(row);row=[];field='';closed=false;continue}
  if(closed&&!/\s/.test(c))throw new Error('Invalid character after quoted CSV field.');
  if(c==='"')throw new Error('Invalid unescaped quote in CSV.');
  if(!closed)field+=c;
 }
 if(quoted)throw new Error('Unclosed quoted CSV field.');
 row.push(field);if(row.some(x=>x.trim()))rows.push(row);
 if(rows.length<2)throw new Error('CSV must contain the header and at least one order.');
 if(rows.length>201)throw new Error('Import up to 200 orders at a time.');
 const header=rows.shift()!.map((x,i)=>x.replace(i===0?/^\uFEFF/:/^$/,'').trim().toLowerCase());
 if(header.length!==CRM_CSV_FIELDS.length||!CRM_CSV_FIELDS.every((x,i)=>x===header[i]))throw new Error('Use the exact Boricart CSV template column order.');
 const seen=new Set<string>();return rows.map((r,i)=>{
  if(r.length!==header.length)throw new Error('Row '+(i+2)+' has the wrong number of columns.');
  const obj=Object.fromEntries(CRM_CSV_FIELDS.map((f,j)=>[f,r[j].trim()])) as CsvOrder;
  if(!obj.external_order_id||seen.has(obj.external_order_id))throw new Error('Missing or duplicate Sniper order ID in row '+(i+2)+'.');
  seen.add(obj.external_order_id);
  if(!obj.customer_name||!obj.phone||!obj.state||!obj.address||!obj.product||!obj.package||!/^\d+$/.test(obj.quantity)||!/^\d+$/.test(obj.total_amount)||obj.delivery_fee&&!/^\d+$/.test(obj.delivery_fee))throw new Error('Incomplete order details or invalid amounts in row '+(i+2)+'.');
  if(!obj.order_date||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(obj.order_date)||Number.isNaN(Date.parse(obj.order_date)))throw new Error('Row '+(i+2)+' requires ISO timestamp with timezone, e.g. 2026-12-29T10:00:00+01:00.');
  if(!['pending','needs_review','cancelled'].includes(obj.status)||obj.payment_status!=='unpaid')throw new Error('Row '+(i+2)+' requires a supported unpaid status. Paid or advanced orders must be individually reviewed.');
  return obj;
 })
}
