# Firestore DEV-Only Read Audit & Safe Read Reduction

## Why the Daily Read Limit Could Be Exceeded in DEV

Code inspection across `src/firebase/config.ts`, `src/firebase/services.ts`, `src/App.tsx`, and `src/pages/admin/TrafficAnalyticsTab.tsx` identified several causes of repeated Firestore reads during normal development cycles (reloads, route switches, HMR, and tab switches):

1. **Unthrottled startup connection check (`src/firebase/config.ts`)**:
   - `testConnection()` executed `getDocFromServer(doc(db, 'test', 'connection'))` on every module evaluation/page reload, bypassing Firestore local cache and consuming a live server read even on isolated `/dev/*` preview routes.
2. **Duplicate initial `orders` reads + auth-transition re-fetches (`src/App.tsx`)**:
   - When an authenticated staff user mounted the app, `loadData()` called `getOrders()` (`getDocs(collection(db, 'orders'))`) at the same time `subscribeToOrders()` attached `onSnapshot(collection(db, 'orders'))`, reading the entire `orders` collection twice.
   - `loadData()` also fired before `authLoading` settled and then re-fired immediately after `isAdmin` resolved, reading `products`, `categories`, `settings`, and `settings/tombstones` multiple times per page open.
   - Isolated preview routes (`/dev/crm-overview-preview`, `/dev/quickwipe-pilot`, `/dev/quickwipe-native`) still mounted `loadData()` against Firestore on load.
   - Local DOM/storage events (`boricart:order_created`, `boricart:product_deleted`, `storage`) re-ran full `loadData()` queries instead of syncing local state/cache.
3. **Repeated catalog/settings/visits reads on reload (`src/firebase/services.ts` & `TrafficAnalyticsTab.tsx`)**:
   - `getProducts()`, `getCategories()`, and `getStoreSettings()` hit Firestore (`settings/tombstones`, `products`, `categories`, `settings/general`) on every DEV reload even when `localStorage` already held valid catalog/settings data.
   - Opening the Marketing/Analytics tab executed `getPageVisits(3000)` (`limit(3000)` against `visits`) every single mount.
   - `subscribeToProduct()` attached **two** concurrent `onSnapshot` listeners (`where('slug', '==', ...)` AND `doc(db, 'products', ...)`), doubling real-time listener reads per product view.
   - `subscribeToOrders()` ran its `/api/orders` background poll interval even when the browser tab was hidden (`document.hidden`).

## Safe DEV-Only Mitigations Applied

All quota-saving caching is strictly gated on `import.meta.env.DEV` so **production correctness, authentication, Firestore security rules, and live staff/order workflows remain untouched**:

- **`src/firebase/config.ts`**:
  - In `import.meta.env.DEV`, `testConnection()` skips `/dev/crm-overview-preview`, `/dev/quickwipe-pilot`, and `/dev/quickwipe-native` completely, and uses `sessionStorage` (`boricart_dev_conn_checked`) so it executes at most once per tab session.
- **`src/firebase/services.ts`**:
  - Added a 10-minute **DEV-only** session read-through cache (`boricart_dev_read_timestamps` in `sessionStorage`) for `getProducts`, `getCategories`, `getStoreSettings`, and `getPageVisits`.
  - Automatically bypassed when `forceRefresh = true` (e.g., clicking Refresh in the CRM) and immediately invalidated by any write mutation (`saveProduct`, `deleteProduct`, `saveCategory`, `deleteCategory`, `updateStoreSettings`).
  - `getPageVisits()` caps DEV non-forced reads at `100` instead of `3000`.
  - `subscribeToProduct()` checks cached product ID first so it attaches **one** `doc()` listener instead of two redundant listeners.
  - `subscribeToOrders()` skips `/api/orders` poll ticks while `document.hidden` is true.
- **`src/App.tsx`**:
  - Skips Firestore `loadData()` completely on isolated `/dev/*` preview routes.
  - Waits for `!authLoading` before calling `loadData()` so boot triggers one load pass instead of two.
  - Removes the redundant `getOrders()` call inside `loadData()`, letting `subscribeToOrders()` remain the single staff orders stream.
  - Updates state directly on local `order_created` / `product_deleted` / `storage` events instead of triggering full-catalog Firestore refetches.

## Safe Development Habits

- Use `/dev/crm-overview-preview` and `/dev/quickwipe-native` for UI/layout inspection — they operate on synthetic/isolated fixtures and trigger zero Firestore reads.
- Avoid spamming browser hard-reloads or opening the Traffic Analytics tab repeatedly before the 9:00 AM daily Firestore read quota reset.
- Use the in-CRM **Refresh** button only when you explicitly need to force-fetch live updates from Firestore (`forceRefresh = true`).
