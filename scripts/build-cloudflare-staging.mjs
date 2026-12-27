// Explicitly isolated staging build. Never use this script for the live domain.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const need = (k) => {
  const value = (process.env[k] || '').trim();
  if (!value) throw new Error('Missing staging configuration: ' + k);
  return value;
};
const name = need('BORICART_STAGING_WORKER_NAME');
const dbId = need('BORICART_STAGING_DB_ID');
const origin = need('BORICART_STAGING_ORIGIN');
const adminEmail = need('BORICART_STAGING_ADMIN_EMAIL');
const firebaseProject = need('BORICART_STAGING_FIREBASE_PROJECT');
const firestoreDb = need('BORICART_STAGING_FIRESTORE_DB');
if (!/^boricart-staging-[a-z0-9-]+$/.test(name)) throw new Error('Refusing non-staging Worker name');
if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(dbId)) throw new Error('Invalid staging D1 ID');
if (!origin.startsWith('https://' + name + '.') || !origin.endsWith('.workers.dev') || new URL(origin).origin !== origin) throw new Error('Only the isolated workers.dev origin is allowed');
if (!/^[^\s"@]+@[^\s"@]+$/.test(adminEmail)) throw new Error('Invalid staging admin email');
const q = (s) => JSON.stringify(s);
const run = (cmd,args,env=process.env) => execFileSync(cmd,args,{stdio:'inherit',env});
run('bunx',['vite','build','--mode','staging'],{...process.env,VITE_STAGING_API_URL:origin});
run('bun',['scripts/prerender.ts']);
fs.appendFileSync('dist/_headers','\n/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n');
fs.writeFileSync('dist/robots.txt','User-agent: *\nDisallow: /\n');
fs.writeFileSync('wrangler.staging.generated.toml',`
name = ${q(name)}
main = "deploy/cloudflare-staging/worker.ts"
compatibility_date = "2025-10-01"
workers_dev = true
[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = true
not_found_handling = "single-page-application"
[[d1_databases]]
binding = "DB"
database_name = "boricart-staging-db"
database_id = ${q(dbId)}
[vars]
ENVIRONMENT = "staging"
ALLOWED_ORIGINS = ${q(origin)}
ROOT_ADMIN_EMAIL = ${q(adminEmail)}
FIREBASE_PROJECT_ID = ${q(firebaseProject)}
FIRESTORE_DATABASE_ID = ${q(firestoreDb)}
CATALOG_SOURCE = "d1"
ENABLE_NATIVE_BUNDLES = "false"
NATIVE_BUNDLES_STAGING_VERIFIED = "false"
ENABLE_NATIVE_BUNDLE_SP6 = "false"
NATIVE_BUNDLE_SP6_STAGING_VERIFIED = "false"
ENABLE_NATIVE_BUNDLE_LEARNING_KIT = "false"
NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED = "false"
DISABLE_LIVE_TRACKING = "true"
DISABLE_AI_BILLING = "true"
`.trimStart());
console.log('Isolated staging build prepared; native checkout and ad tracking locked.');
