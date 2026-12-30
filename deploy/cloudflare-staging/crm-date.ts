export const watToday=()=>new Date(Date.now()+3600000).toISOString().slice(0,10);
export function validDate(value:unknown):value is string{
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
export function readDateRange(url:URL){
 const from=url.searchParams.get('from')||'0001-01-01',to=url.searchParams.get('to')||watToday();
 if(!validDate(from)||!validDate(to)||from>to)return null;
 return {from,to};
}
