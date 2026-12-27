import React from 'react';
import { ChevronDown, Heart, House, LayoutGrid, MapPin, MessageCircle, Package, Search, ShoppingBag, Sparkles, Tag, Truck, Headphones } from 'lucide-react';
type Props={route:string;filter?:string;search:string;setSearch:(text:string)=>void;navigate:(name:string,params?:Record<string,any>)=>void;contactUrl:string;wishlistCount:number};
export function ReleaseStoreHeader({route,filter,search,setSearch,navigate,contactUrl,wishlistCount}:Props){
 const open=(name:string,p?:Record<string,any>)=>navigate(name,p);
 const nav=[
  {label:'Home',Icon:House,active:route==='home',go:()=>open('home')},
  {label:'Bundles',Icon:Package,active:route==='shop'&&filter==='bundle',go:()=>open('shop',{filter:'bundle'})},
  {label:'Single Offers',Icon:ShoppingBag,active:route==='shop'&&filter==='single',go:()=>open('shop',{filter:'single'})},
  {label:'Categories',Icon:LayoutGrid,active:route==='category',go:()=>open('category',{slug:'all'})},
  {label:'Special Offers',Icon:Tag,active:route==='shop'&&filter==='deals',go:()=>open('shop',{filter:'deals'})},
  {label:'Delivery',Icon:Truck,active:route==='delivery-policy',go:()=>open('delivery-policy')},
 ];
 return <header className="release-header">
  <div className="release-header-inner">
   <div className="release-head-row">
    <button className="release-logo" aria-label="Boricart home" onClick={()=>open('home')}><img src="/assets/aistudio/boricart_logo_transparent.png" alt="Boricart"/></button>
    <button className="release-location" aria-label="Delivery across Nigeria" onClick={()=>open('delivery-policy')}><MapPin size={20}/><span className="release-location-desktop">Deliver across Nigeria</span><span className="release-location-mobile">Nigeria</span><ChevronDown size={14}/></button>
    <form className="release-search" role="search" onSubmit={e=>{e.preventDefault();open('shop',{search:search.trim()})}}><Search size={23} aria-hidden="true"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search for products, brands and more" aria-label="Search products"/><button type="submit" aria-label="Search"><Search size={21}/></button></form>
    <div className="release-head-actions">
     <button className="release-shop-pill" onClick={()=>open('shop')}><ShoppingBag size={21}/><span>Shop</span></button>
     <a className="release-action" aria-label="WhatsApp customer support" href={contactUrl}><MessageCircle size={22}/><span>WhatsApp</span></a>
     <button className="release-action release-fav" aria-label="Favourites" onClick={()=>open('favourites')}><Heart size={23}/><span>Favourites</span>{wishlistCount>0&&<small>{wishlistCount}</small>}</button>
     <a className="release-action release-support" aria-label="Customer support" href={contactUrl}><Headphones size={22}/><span>Support</span></a>
    </div>
   </div>
   <nav className="release-nav" aria-label="Shop navigation">
     {nav.map(({label,Icon,active,go})=><button key={label} className={active?'active':''} aria-current={active?'page':undefined} onClick={go}><Icon size={28} strokeWidth={2.1}/><span>{label}</span></button>)}
     <button className="release-nav-accent" onClick={()=>open('shop')}><Sparkles size={27} strokeWidth={2.1}/><span>Explore Boricart</span></button>
   </nav>
  </div>
 </header>
}
