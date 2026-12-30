#!/usr/bin/env bash
set -euo pipefail
npx vite build --config vite.crm.config.ts
mv dist-crm/crm.html dist-crm/index.html
mkdir -p dist-crm/assets/aistudio
cp public/assets/aistudio/{boricart_logo.png,image_af74bfee.png} dist-crm/assets/aistudio/
cp public/_headers dist-crm/
npx esbuild deploy/cloudflare-staging/crm-standalone-release.ts --bundle --format=esm --platform=browser --target=es2022 --outfile=dist-crm/_worker.js
