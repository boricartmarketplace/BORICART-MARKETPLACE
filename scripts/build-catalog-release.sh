#!/usr/bin/env bash
set -euo pipefail
VITE_CATALOG_RELEASE=true VITE_ENABLE_NATIVE_BUNDLES=false npx vite build --mode catalog-release --config vite.release.config.ts
mv dist-release/release.html dist-release/index.html
mkdir -p dist-release/assets/aistudio
cp public/assets/aistudio/{boricart_logo.png,boricart_logo_transparent.png,image_af74bfee.png} dist-release/assets/aistudio/
cp public/_headers dist-release/
npx esbuild deploy/cloudflare-staging/catalog-release.ts --bundle --format=esm --platform=browser --target=es2022 --outfile=dist-release/_worker.js
