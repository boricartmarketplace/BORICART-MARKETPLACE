import React from 'react';
export type Period='all'|'today'|'week'|'month'|'year'|'custom';
export type DateRange={period:Period;from:string;to:string};
export const watToday=()=>new Date(Date.now()+3600000).toISOString().slice(0,10);
export function rangeFor(period:Period,previous?:DateRange):DateRange{
 const today=watToday(),d=new Date(today+'T00:00:00Z');
 if(period==='all')return {period,from:'',to:''};
 if(period==='custom')return {period,from:previous?.from||today,to:previous?.to||today};
 if(period==='week')d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
 if(period==='month')d.setUTCDate(1);
 if(period==='year'){d.setUTCMonth(0);d.setUTCDate(1)}
 return {period,from:d.toISOString().slice(0,10),to:today};
}
export const dateParams=(range:DateRange)=>({...range.from?{from:range.from}:{},...range.to?{to:range.to}:{}});
const input='w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm bg-white text-stone-900';
export default function CrmDateFilter({value,onChange,label='Date range (WAT)'}:{value:DateRange;onChange:(range:DateRange)=>void;label?:string}){
 return <div className="flex flex-wrap items-end gap-2"><label className="text-sm font-medium">{label}<select className={input} value={value.period} onChange={e=>onChange(rangeFor(e.target.value as Period,value))}><option value="all">All time</option><option value="today">Today</option><option value="week">This week</option><option value="month">This month</option><option value="year">This year</option><option value="custom">Custom dates</option></select></label>{value.period==='custom'&&<><label className="text-sm font-medium">From<input className={input} type="date" value={value.from} onChange={e=>onChange({...value,from:e.target.value})}/></label><label className="text-sm font-medium">To<input className={input} type="date" value={value.to} onChange={e=>onChange({...value,to:e.target.value})}/></label></>}</div>
}
