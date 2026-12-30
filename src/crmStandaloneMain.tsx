import React from 'react';
import {createRoot} from 'react-dom/client';
import {AuthProvider,useAuth} from './context/AuthContext';
import {AdminLogin} from './pages/admin/AdminLogin';
import CrmOrdersWorkflowTab from './pages/admin/CrmOrdersWorkflowTab';
import './index.css';
function Portal(){
  const {isLoading,isAdmin,user,staffUser,baseRole,logout}=useAuth();
  if(isLoading)return <main className="min-h-screen grid place-items-center bg-orange-50"><p role="status">Verifying staff session…</p></main>;
  if(!isAdmin||!user)return <main className="min-h-screen bg-orange-50"><AdminLogin onNavigate={()=>{}}/></main>;
  if(baseRole!=='overall_admin'&&baseRole!=='order_dispatcher')return <main className="p-8">CRM staff access required. <button onClick={()=>void logout()}>Sign out</button></main>;
  return <div className="min-h-screen bg-[#fffaf5]"><header className="bg-[#1C1D23] text-white p-4 flex flex-wrap justify-between items-center gap-3"><strong>Boricart · Private Sales CRM</strong><span>{staffUser?.name} · {baseRole==='overall_admin'?'Owner':'Staff'}</span><button onClick={()=>void logout()} className="rounded-xl px-4 py-2 border border-white/40">Sign out</button></header><main className="max-w-7xl mx-auto p-4 sm:p-7"><CrmOrdersWorkflowTab/></main></div>
}
createRoot(document.getElementById('root')!).render(<AuthProvider><Portal/></AuthProvider>);
