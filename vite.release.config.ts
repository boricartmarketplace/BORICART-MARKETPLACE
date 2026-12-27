import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
export default defineConfig({plugins:[react(),tailwindcss()],resolve:{alias:{'@':path.resolve('.')}},publicDir:false,build:{outDir:'dist-release',emptyOutDir:true,rollupOptions:{input:path.resolve('release.html')}}});
