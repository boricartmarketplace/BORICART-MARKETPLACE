import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AuthProvider,useAuth} from './context/AuthContext';
import {AdminLogin} from './pages/admin/AdminLogin';
import NativeOrderForm from './pages/NativeOrderForm';
import CrmAgentStockTab from './pages/admin/CrmAgentStockTab';
import CrmStaffManagementTab from './pages/admin/CrmStaffManagementTab';
import CrmNativeFormsTab from './pages/admin/CrmNativeFormsTab';
import CrmFinanceDashboard from './pages/admin/CrmFinanceDashboard';
import CrmOrdersWorkflowTab from './pages/admin/CrmOrdersWorkflowTab';
import './index.css';
function Portal(){
  const {isLoading,isAdmin,user,staffUser,baseRole,financeOwner,hrAccess,logout}=useAuth();
  const [tab,setTab]=useState<'orders'|'finance'|'forms'|'stock'|'staff'>('orders');
  if(isLoading)return <main className="min-h-screen grid place-items-center bg-orange-50"><p role="status">Verifying staff session…</p></main>;
  if(!isAdmin||!user)return <main className="min-h-screen bg-orange-50"><AdminLogin onNavigate={()=>{}}/></main>;
  if(baseRole!=='overall_admin'&&baseRole!=='order_dispatcher')return <main className="p-8">CRM staff access required. <button onClick={()=>void logout()}>Sign out</button></main>;
  return <div className="min-h-screen bg-[#fffaf5]"><header className="bg-[#1C1D23] text-white p-4 flex flex-wrap justify-between items-center gap-3"><strong>Boricart · Private Sales CRM</strong><span>{staffUser?.name} · {financeOwner?'Owner':hrAccess?'HR manager':'Staff'}</span><button onClick={()=>void logout()} className="rounded-xl px-4 py-2 border border-white/40">Sign out</button></header><main className="max-w-7xl mx-auto p-4 sm:p-7">{financeOwner&&<nav className="flex flex-wrap gap-3 pb-4"><button className={'px-5 py-2 rounded-full font-bold '+(tab==='orders'?'bg-[#FF6B00]':'bg-white border')} onClick={()=>setTab('orders')}>Orders</button><button className={'px-5 py-2 rounded-full font-bold '+(tab==='finance'?'bg-[#FF6B00]':'bg-white border')} onClick={()=>setTab('finance')}>Financial dashboard 🔒</button><button className={'px-5 py-2 rounded-full font-bold '+(tab==='forms'?'bg-[#FF6B00]':'bg-white border')} onClick={()=>setTab('forms')}>Order forms</button><button className={'px-5 py-2 rounded-full font-bold '+(tab==='stock'?'bg-[#FF6B00]':'bg-white border')} onClick={()=>setTab('stock')}>Agent stock</button><button className={'px-5 py-2 rounded-full font-bold '+(tab==='staff'?'bg-[#FF6B00]':'bg-white border')} onClick={()=>setTab('staff')}>Staff & HR</button></nav>}{hrAccess&&!financeOwner?<CrmStaffManagementTab/>:financeOwner&&tab==='finance'?<CrmFinanceDashboard/>:financeOwner&&tab==='forms'?<CrmNativeFormsTab/>:financeOwner&&tab==='stock'?<CrmAgentStockTab/>:financeOwner&&tab==='staff'?<CrmStaffManagementTab/>:<CrmOrdersWorkflowTab/>}</main></div>
}
const publicForm=location.pathname.match(/^\/order\/([a-z0-9-]{1,50})\/?$/);
createRoot(document.getElementById('root')!).render(publicForm?<NativeOrderForm slug={publicForm[1]}/>:<AuthProvider><Portal/></AuthProvider>);
