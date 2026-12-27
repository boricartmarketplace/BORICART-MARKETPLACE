import React from 'react';
import {createRoot} from 'react-dom/client';
import CatalogReleaseApp from './CatalogReleaseApp';
import './index.css';
class ReleaseErrorBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}> {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 componentDidCatch(error:Error){console.error('Storefront rendering error:',error.message)}
 render(){if(this.state.failed)return <main className="p-10 text-center"><h1>Our shop is being updated</h1><p>Contact Boricart customer support on 07073917746.</p><a href="https://wa.me/2347073917746">Chat on WhatsApp</a></main>;return this.props.children}
}
createRoot(document.getElementById('root')!).render(<ReleaseErrorBoundary><CatalogReleaseApp/></ReleaseErrorBoundary>);
