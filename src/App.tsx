import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider, useCart } from './context/CartContext';
import { WishlistProvider } from './context/WishlistContext';
import { Header } from './components/common/Header';
import { Footer } from './components/common/Footer';
import { CartDrawer } from './components/common/CartDrawer';
import { MobileBottomBar } from './components/common/MobileBottomBar';
import { WhatsAppButton } from './components/common/WhatsAppButton';
import { HomePage } from './pages/HomePage';
import { ShopPage } from './pages/ShopPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderConfirmationPage } from './pages/OrderConfirmationPage';
import { ContactPage } from './pages/ContactPage';
import { AboutPage } from './pages/AboutPage';
import { PolicyPages } from './pages/PolicyPages';
import { AdminLogin } from './pages/admin/AdminLogin';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { DevQuickWipePilotPage } from './pages/DevQuickWipePilotPage';
import { DevQuickWipeNativeTestPage } from './pages/DevQuickWipeNativeTestPage';
import { DevSp6NativeTestPage } from './pages/DevSp6NativeTestPage';
import { DevLearningKitNativeTestPage } from './pages/DevLearningKitNativeTestPage';
import { DevCrmOverviewPreviewPage } from './pages/DevCrmOverviewPreviewPage';
import { NativeBundleOfferPage } from './pages/NativeBundleOfferPage';
import { Product, Category, HomepageBanner, Order, StoreSettings, PageVisit } from './types';
import type { BannersSource } from './components/home/PromoShowcaseSlider';
import {
  getProducts,
  getCategories,
  getOrders,
  getStoreSettings,
  getInitialFastProducts,
  subscribeToProduct,
  subscribeToOrders,
  recordPageVisit,
} from './firebase/services';
import {
  fetchPublicStagingHomepage,
  isStagingCatalogApiEnabled,
} from './services/stagingCatalogService';
import { DEFAULT_SETTINGS, INITIAL_PRODUCTS, INITIAL_CATEGORIES } from './data/initialCatalog';
import { initPixels, trackPageView, captureAdAttribution, resolveTrafficSourceInfo } from './services/pixelService';
import { formatSocialImage } from './utils/seoMetaInjector';

// Parse initial route from URL path, query, or hash
function parseRouteFromLocation(isAdminUser: boolean): { route: string; params: Record<string, any> } {
  let pathname = window.location.pathname;
  let search = new URLSearchParams(window.location.search);
  let hash = window.location.hash;

  // 0. Handle SPA 404 static hosting redirect (?redirect=/product/slug)
  if (search.has('redirect')) {
    const rawRedirect = decodeURIComponent(search.get('redirect') || '');
    if (rawRedirect) {
      try {
        const parsed = new URL(rawRedirect, window.location.origin);
        pathname = parsed.pathname;
        hash = parsed.hash;
        search = parsed.searchParams;
        window.history.replaceState(null, '', pathname + (parsed.search || '') + (hash || ''));
      } catch {
        if (rawRedirect.startsWith('/')) {
          pathname = rawRedirect.split('?')[0].split('#')[0];
          window.history.replaceState(null, '', rawRedirect);
        }
      }
    }
  }

  const pLower = pathname.toLowerCase();
  const hLower = hash.toLowerCase();

  // 1. Dedicated Admin Portal Links (/admin, /admin-login, /admin-dashboard, #admin, #/admin, ?admin=1)
  if (
    pLower === '/admin' ||
    pLower.startsWith('/admin/') ||
    pLower === '/admin-login' ||
    pLower === '/admin-dashboard' ||
    hLower === '#admin' ||
    hLower === '#/admin' ||
    hLower.startsWith('#/admin/') ||
    hLower === '#dashboard' ||
    hLower === '#/dashboard' ||
    hLower === '#admin-login' ||
    hLower === '#/admin-login' ||
    hLower === '#admin-dashboard' ||
    hLower === '#/admin-dashboard' ||
    search.has('admin')
  ) {
    return { route: isAdminUser ? 'admin-dashboard' : 'admin-login', params: {} };
  }

  // 2. Product Sales Page Links (/product/:slug, /products/:slug, /p/:slug, #/product/:slug, ?product=:slug, ?p=:slug)
  if (pLower.startsWith('/product/')) {
    const rawSlug = pathname.slice('/product/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'product', params: { slug } };
  }
  if (pLower.startsWith('/products/')) {
    const rawSlug = pathname.slice('/products/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'product', params: { slug } };
  }
  if (pLower.startsWith('/p/')) {
    const rawSlug = pathname.slice('/p/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'product', params: { slug } };
  }
  if (hLower.startsWith('#/product/')) {
    const rawSlug = hash.slice('#/product/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'product', params: { slug } };
  }
  if (hLower.startsWith('#/p/')) {
    const rawSlug = hash.slice('#/p/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'product', params: { slug } };
  }
  if (search.has('product')) {
    const slug = search.get('product')?.trim() || '';
    if (slug) return { route: 'product', params: { slug } };
  }
  if (search.has('p')) {
    const slug = search.get('p')?.trim() || '';
    if (slug) return { route: 'product', params: { slug } };
  }

  // 3. Category Links (/category/:slug, #/category/:slug, ?category=:slug, ?c=:slug)
  if (pLower.startsWith('/category/')) {
    const rawSlug = pathname.slice('/category/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'category', params: { categoryId: slug, slug } };
  }
  if (pLower.startsWith('/c/')) {
    const rawSlug = pathname.slice('/c/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'category', params: { categoryId: slug, slug } };
  }
  if (hLower.startsWith('#/category/')) {
    const rawSlug = hash.slice('#/category/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'category', params: { categoryId: slug, slug } };
  }
  if (search.has('category')) {
    const slug = search.get('category')?.trim() || '';
    if (slug) return { route: 'category', params: { categoryId: slug, slug } };
  }
  if (search.has('c')) {
    const slug = search.get('c')?.trim() || '';
    if (slug) return { route: 'category', params: { categoryId: slug, slug } };
  }

  // 4. Dedicated Native Premium Bundle Offer pages (/offers/:slug, feature-flagged OFF in production)
  if (pLower.startsWith('/offers/')) {
    const rawSlug = pathname.slice('/offers/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'offer', params: { slug } };
  }
  if (hLower.startsWith('#/offers/')) {
    const rawSlug = hash.slice('#/offers/'.length).split('/')[0].split('?')[0];
    const slug = decodeURIComponent(rawSlug).trim();
    if (slug) return { route: 'offer', params: { slug } };
  }

  // 4B. DEV-only QuickWipe Pilot diagnostic & native test routes (never enabled in production builds)
  if (
    import.meta.env.DEV &&
    (pLower === '/dev/quickwipe-pilot' || hLower === '#/dev/quickwipe-pilot')
  ) {
    return { route: 'dev-quickwipe-pilot', params: {} };
  }
  if (
    import.meta.env.DEV &&
    (pLower === '/dev/quickwipe-native' || hLower === '#/dev/quickwipe-native')
  ) {
    return { route: 'dev-quickwipe-native', params: {} };
  }
  if (
    import.meta.env.DEV &&
    (pLower === '/dev/sp6-native' || hLower === '#/dev/sp6-native')
  ) {
    return { route: 'dev-sp6-native', params: {} };
  }
  if (
    import.meta.env.DEV &&
    (pLower === '/dev/learning-kit-native' || hLower === '#/dev/learning-kit-native')
  ) {
    return { route: 'dev-learning-kit-native', params: {} };
  }
  if (
    import.meta.env.DEV &&
    (pLower === '/dev/crm-overview-preview' || hLower === '#/dev/crm-overview-preview')
  ) {
    return { route: 'dev-crm-overview-preview', params: {} };
  }

  // 5. Standard Static Pages
  if (pLower === '/shop' || hLower === '#/shop') return { route: 'shop', params: {} };
  if (pLower === '/cart' || hLower === '#/cart') return { route: 'cart', params: {} };
  if (pLower === '/checkout' || hLower === '#/checkout') return { route: 'checkout', params: {} };
  if (pLower === '/order-confirmation' || hLower === '#/order-confirmation') return { route: 'order-confirmation', params: {} };
  if (pLower === '/contact' || hLower === '#/contact') return { route: 'contact', params: {} };
  if (pLower === '/about' || hLower === '#/about') return { route: 'about', params: {} };
  if (pLower === '/delivery-policy' || hLower === '#/delivery-policy') return { route: 'delivery-policy', params: {} };
  if (pLower === '/terms' || hLower === '#/terms') return { route: 'terms', params: {} };
  if (pLower === '/privacy' || hLower === '#/privacy') return { route: 'privacy', params: {} };

  return { route: 'home', params: {} };
}

function MainApp() {
  const { isAdmin, user, isLoading: authLoading } = useAuth();
  const { toastMessage, clearToast } = useCart();

  const [currentRoute, setCurrentRoute] = useState<string>(() => parseRouteFromLocation(false).route);
  const [routeParams, setRouteParams] = useState<Record<string, any>>(() => parseRouteFromLocation(false).params);
  const [products, setProducts] = useState<Product[]>(getInitialFastProducts);
  const [categories, setCategories] = useState<Category[]>(() => INITIAL_CATEGORIES);
  const [homepageBanners, setHomepageBanners] = useState<HomepageBanner[]>([]);
  const [homepageCategories, setHomepageCategories] = useState<Category[] | undefined>(undefined);
  const [bannersSource, setBannersSource] = useState<BannersSource>(() =>
    isStagingCatalogApiEnabled()
      ? 'd1'
      : import.meta.env.DEV
      ? 'dev_preview'
      : 'unavailable'
  );
  const [bannersError, setBannersError] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Initialize pixels when settings update
  useEffect(() => {
    if (settings.pixels) {
      initPixels(settings.pixels);
    }
  }, [settings.pixels]);

  const isIsolatedDevRoute =
    import.meta.env.DEV &&
    (currentRoute === 'dev-quickwipe-pilot' ||
      currentRoute === 'dev-quickwipe-native' ||
      currentRoute === 'dev-sp6-native' ||
      currentRoute === 'dev-learning-kit-native' ||
      currentRoute === 'dev-crm-overview-preview');

  // Load store catalog/categories/settings from Firestore + dynamic homepage banners/categories from staging D1 when configured
  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (isIsolatedDevRoute) {
        setIsLoading(false);
        return;
      }
      try {
        const [fetchedProducts, fetchedCategories, fetchedSettings] = await Promise.all([
          getProducts(!isAdmin, forceRefresh),
          getCategories(forceRefresh),
          getStoreSettings(forceRefresh),
        ]);

        setProducts(fetchedProducts);
        setCategories(fetchedCategories);
        setSettings(fetchedSettings);

        if (isStagingCatalogApiEnabled()) {
          try {
            const hp = await fetchPublicStagingHomepage();
            if (hp.bannersMigrated) {
              setHomepageBanners(hp.banners);
              setBannersSource('d1');
              setBannersError(null);
            } else {
              setHomepageBanners([]);
              setBannersSource('unavailable');
              setBannersError('Homepage banner storage has not been migrated yet.');
            }
            if (hp.categoriesMigrated) {
              setHomepageCategories(hp.categories);
            } else {
              setHomepageCategories(undefined);
            }
          } catch {
            setHomepageBanners([]);
            setHomepageCategories(undefined);
            setBannersSource('unavailable');
            setBannersError('Could not load featured homepage banners right now.');
          }
        } else {
          setHomepageBanners([]);
          setHomepageCategories(undefined);
          setBannersSource(import.meta.env.DEV ? 'dev_preview' : 'unavailable');
          setBannersError(
            import.meta.env.DEV ? null : 'Homepage banner service is not connected.'
          );
        }

        if (fetchedSettings?.pixels) {
          initPixels(fetchedSettings.pixels);
        }
      } catch (err) {
        console.error('Data loading error:', err);
      } finally {
        setIsLoading(false);
      }
    },
    [isAdmin, isIsolatedDevRoute]
  );

  useEffect(() => {
    if (authLoading || isIsolatedDevRoute) return;
    void loadData(false);
  }, [authLoading, isIsolatedDevRoute, loadData]);

  // Listen to live events across store (orders, new products, deleted products, cross-tab admin updates)
  useEffect(() => {
    const handleOrderCreated = (event: Event) => {
      const customEvent = event as CustomEvent<Order>;
      if (customEvent.detail) {
        setOrders((prev) => [customEvent.detail, ...prev.filter((o) => o.id !== customEvent.detail.id)]);
      }
    };

    const handleProductSaved = (event: Event) => {
      const customEvent = event as CustomEvent<Product>;
      if (customEvent?.detail?.id) {
        const updatedProd = customEvent.detail;
        setProducts((prev) => {
          const exists = prev.some((p) => p.id === updatedProd.id || p.slug === updatedProd.slug);
          if (exists) {
            return prev.map((p) =>
              p.id === updatedProd.id || p.slug === updatedProd.slug ? updatedProd : p
            );
          }
          return [updatedProd, ...prev];
        });
      }
    };

    const handleProductDeleted = (event: Event) => {
      const customEvent = event as CustomEvent<{ id?: string; slug?: string }>;
      if (customEvent?.detail?.id || customEvent?.detail?.slug) {
        const { id, slug } = customEvent.detail;
        setProducts((prev) => prev.filter((p) => p.id !== id && (!slug || p.slug !== slug)));
      }
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === 'boricart_catalog_products') {
        setProducts(getInitialFastProducts());
      } else if (e.key === 'boricart_store_settings') {
        void getStoreSettings(false).then(setSettings);
      }
    };

    window.addEventListener('boricart:order_created', handleOrderCreated);
    window.addEventListener('boricart:product_saved', handleProductSaved);
    window.addEventListener('boricart:product_deleted', handleProductDeleted);
    window.addEventListener('storage', handleStorageSync);

    return () => {
      window.removeEventListener('boricart:order_created', handleOrderCreated);
      window.removeEventListener('boricart:product_saved', handleProductSaved);
      window.removeEventListener('boricart:product_deleted', handleProductDeleted);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, []);

  // Real-time Firestore listener on the active Direct-to-Consumer product page so price/offer edits update live
  useEffect(() => {
    if (currentRoute !== 'product' || isIsolatedDevRoute) return;
    const targetSlugOrId = String(routeParams.slug || routeParams.id || '').trim();
    if (!targetSlugOrId) return;

    const unsubscribe = subscribeToProduct(targetSlugOrId, (freshProduct) => {
      if (!freshProduct) return;
      setProducts((prev) => {
        const exists = prev.some(
          (p) => p.id === freshProduct.id || (freshProduct.slug && p.slug === freshProduct.slug)
        );
        if (exists) {
          return prev.map((p) =>
            p.id === freshProduct.id || (freshProduct.slug && p.slug === freshProduct.slug)
              ? freshProduct
              : p
          );
        }
        return [freshProduct, ...prev];
      });
    });

    return () => unsubscribe();
  }, [currentRoute, routeParams.slug, routeParams.id]);

  // Real-time live order subscription ONLY for verified authenticated staff
  useEffect(() => {
    if (!isAdmin || !user) {
      setOrders([]);
      return;
    }
    const unsubscribe = subscribeToOrders((liveOrders) => {
      setOrders(liveOrders);
    });
    return () => unsubscribe();
  }, [isAdmin, user]);

  // Automatic storefront traffic, per-link visits & traffic source analytics recorder
  const lastTrackedVisitRef = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    if (
      currentRoute === 'admin-dashboard' ||
      currentRoute === 'admin-login' ||
      currentRoute === 'dev-quickwipe-pilot' ||
      currentRoute === 'dev-quickwipe-native' ||
      currentRoute === 'dev-sp6-native' ||
      currentRoute === 'dev-crm-overview-preview' ||
      (currentRoute === 'offer' && import.meta.env.DEV)
    ) {
      return;
    }

    let normalizedPath = '/';
    let pageLabel = 'Homepage';
    let pageType: PageVisit['pageType'] = 'home';
    let productSlug: string | undefined;

    if (currentRoute === 'product') {
      const target = String(routeParams.slug || routeParams.id || '').trim();
      const matched = products.find(
        (p) =>
          p.slug.toLowerCase() === target.toLowerCase() ||
          p.id.toLowerCase() === target.toLowerCase()
      );
      productSlug = matched?.slug || target || undefined;
      normalizedPath = productSlug ? `/product/${productSlug}` : '/product';
      pageLabel = matched?.name || (productSlug ? `Product: ${productSlug}` : 'Product Page');
      pageType = 'product';
    } else if (currentRoute === 'category') {
      const catSlug = String(routeParams.slug || routeParams.categoryId || '').trim();
      const matchedCat = categories.find(
        (c) => c.slug === catSlug || c.id === catSlug
      );
      normalizedPath = catSlug ? `/category/${catSlug}` : '/category';
      pageLabel = matchedCat ? `Category: ${matchedCat.name}` : `Category: ${catSlug || 'All'}`;
      pageType = 'category';
    } else if (currentRoute === 'shop') {
      normalizedPath = '/shop';
      pageLabel = 'Shop All Products';
      pageType = 'shop';
    } else if (currentRoute === 'checkout' || currentRoute === 'cart' || currentRoute === 'order-confirmation') {
      normalizedPath = `/${currentRoute}`;
      pageLabel =
        currentRoute === 'checkout'
          ? 'Checkout'
          : currentRoute === 'cart'
          ? 'Shopping Cart'
          : 'Order Confirmation';
      pageType = 'checkout';
    } else if (currentRoute !== 'home') {
      normalizedPath = `/${currentRoute}`;
      pageLabel = currentRoute.charAt(0).toUpperCase() + currentRoute.slice(1).replace(/-/g, ' ');
      pageType = 'other';
    }

    const now = Date.now();
    const visitKey = `${normalizedPath}`;
    if (
      lastTrackedVisitRef.current &&
      lastTrackedVisitRef.current.key === visitKey &&
      now - lastTrackedVisitRef.current.at < 4000
    ) {
      return;
    }
    lastTrackedVisitRef.current = { key: visitKey, at: now };

    const trafficSource = resolveTrafficSourceInfo();
    recordPageVisit({
      path: normalizedPath,
      pageLabel,
      pageType,
      productSlug,
      source: trafficSource.source,
      medium: trafficSource.medium,
      campaign: trafficSource.campaign,
      referrer: trafficSource.referrer,
    }).catch(() => {});
  }, [currentRoute, routeParams.slug, routeParams.id, routeParams.categoryId]);

  // Scoped Pixel PageView tracker: fires Global + Page-Specific + All-Product-Pages + Individual Product pixels
  // on BOTH direct ad landings and in-app navigation (never fires on admin routes).
  const lastPixelPageKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      currentRoute === 'admin-dashboard' ||
      currentRoute === 'admin-login' ||
      currentRoute === 'dev-quickwipe-pilot' ||
      currentRoute === 'dev-quickwipe-native' ||
      currentRoute === 'dev-sp6-native' ||
      currentRoute === 'dev-crm-overview-preview' ||
      (currentRoute === 'offer' && import.meta.env.DEV)
    ) {
      return;
    }

    let normalizedPath = '/';
    let pageLabel = 'Homepage';
    let matchedProd: Product | null = null;

    if (currentRoute === 'product') {
      const target = String(routeParams.slug || routeParams.id || '').trim().toLowerCase();
      matchedProd =
        products.find(
          (p) =>
            p.slug.toLowerCase() === target ||
            p.id.toLowerCase() === target ||
            (p.sku && p.sku.toLowerCase() === target)
        ) || null;
      normalizedPath = matchedProd
        ? `/product/${matchedProd.slug}`
        : target
        ? `/product/${target}`
        : '/product';
      pageLabel = matchedProd?.name || (target ? `Product: ${target}` : 'Product Page');
    } else if (currentRoute === 'category') {
      const catSlug = String(routeParams.slug || routeParams.categoryId || '').trim();
      const matchedCat = categories.find((c) => c.slug === catSlug || c.id === catSlug);
      normalizedPath = catSlug ? `/category/${catSlug}` : '/category';
      pageLabel = matchedCat ? `Category: ${matchedCat.name}` : `Category: ${catSlug || 'All'}`;
    } else if (currentRoute !== 'home') {
      normalizedPath = `/${currentRoute}`;
      pageLabel = currentRoute
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }

    const dedupKey = `${currentRoute}|${normalizedPath}|${matchedProd?.id || ''}|${
      settings.pixels?.facebookPixelId || ''
    }|${settings.pixels?.googleTagId || ''}|${settings.pixels?.tiktokPixelId || ''}|${
      matchedProd?.productPixels?.facebookPixelId || ''
    }|${matchedProd?.productPixels?.tiktokPixelId || ''}|${
      matchedProd?.productPixels?.googleTagId || ''
    }`;

    if (lastPixelPageKeyRef.current === dedupKey) return;
    lastPixelPageKeyRef.current = dedupKey;

    if (settings.pixels) {
      initPixels(settings.pixels);
    }

    trackPageView(pageLabel, normalizedPath, {
      pageKey: currentRoute,
      pageName: pageLabel,
      path: normalizedPath,
      product: matchedProd,
    });
  }, [
    currentRoute,
    routeParams.slug,
    routeParams.id,
    routeParams.categoryId,
    products,
    categories,
    settings.pixels,
  ]);

  // Parse initial route and capture UTM ad attribution from URL on boot
  useEffect(() => {
    captureAdAttribution();
    const initial = parseRouteFromLocation(isAdmin);
    setCurrentRoute(initial.route);
    setRouteParams(initial.params);

    const handleLocationChange = () => {
      captureAdAttribution();
      const updated = parseRouteFromLocation(isAdmin);
      setCurrentRoute(updated.route);
      setRouteParams(updated.params);
    };

    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
    };
  }, [isAdmin]);

  // Dynamic SEO & Title synchronization
  useEffect(() => {
    const baseTitle = 'BORICART — Everyday Solutions. Better Living.';
    const setMeta = (selector: string, attr: string, val: string) => {
      let el = document.querySelector(selector);
      if (!el) {
        el = document.createElement('meta');
        const match = selector.match(/\[(.*?)="?(.*?)"?\]/);
        if (match) {
          el.setAttribute(match[1], match[2]);
          document.head.appendChild(el);
        }
      }
      el.setAttribute(attr, val);
    };

    if (currentRoute === 'product') {
      const activeProd = products.find((p) => p.slug === routeParams.slug || p.id === routeParams.id);
      if (activeProd) {
        const prodTitle = `${activeProd.name} — Buy Online & Pay on Delivery | Boricart`;
        const metaDesc = (
          activeProd.shortDescription ||
          activeProd.headline ||
          activeProd.description ||
          `Order ${activeProd.name} online at Boricart Nigeria with Cash on Delivery.`
        ).replace(/\r?\n|\r/g, ' ').slice(0, 160);
        const socialImg = formatSocialImage(
          activeProd.mainImage || (Array.isArray(activeProd.images) ? activeProd.images[0] : undefined),
          'https://www.boricart.com.ng',
          activeProd.name
        );
        const prodUrl = `https://www.boricart.com.ng/product/${activeProd.slug || activeProd.id}`;

        document.title = prodTitle;
        setMeta('meta[name="description"]', 'content', metaDesc);
        setMeta('meta[property="og:title"]', 'content', `${activeProd.name} — Boricart Nigeria`);
        setMeta('meta[property="og:description"]', 'content', metaDesc);
        setMeta('meta[property="og:image"]', 'content', socialImg.url);
        setMeta('meta[property="og:image:secure_url"]', 'content', socialImg.secureUrl);
        setMeta('meta[property="og:image:type"]', 'content', socialImg.type);
        setMeta('meta[property="og:image:width"]', 'content', String(socialImg.width));
        setMeta('meta[property="og:image:height"]', 'content', String(socialImg.height));
        setMeta('meta[property="og:image:alt"]', 'content', socialImg.alt);
        setMeta('meta[property="og:url"]', 'content', prodUrl);
        setMeta('meta[property="og:type"]', 'content', 'product');
        setMeta('meta[name="twitter:card"]', 'content', 'summary_large_image');
        setMeta('meta[name="twitter:title"]', 'content', `${activeProd.name} — Boricart Nigeria`);
        setMeta('meta[name="twitter:description"]', 'content', metaDesc);
        setMeta('meta[name="twitter:image"]', 'content', socialImg.url);
        setMeta('meta[name="twitter:image:alt"]', 'content', socialImg.alt);
      }
    } else if (currentRoute === 'category') {
      const activeCat = categories.find((c) => c.slug === routeParams.slug || c.id === routeParams.categoryId);
      if (activeCat) {
        document.title = `${activeCat.name} Solutions — Boricart Nigeria`;
      }
    } else if (currentRoute === 'shop') {
      document.title = 'Shop Everyday Solutions — Boricart Nigeria';
    } else if (currentRoute === 'cart') {
      document.title = 'Shopping Cart — Boricart Nigeria';
    } else if (currentRoute === 'checkout') {
      document.title = 'Cash on Delivery Checkout — Boricart Nigeria';
    } else if (currentRoute === 'admin-dashboard' || currentRoute === 'admin-login') {
      document.title = 'Boricart Portal — Staff & Store Management';
    } else {
      document.title = baseTitle;
    }
  }, [currentRoute, routeParams, products, categories]);

  // Navigate handler that synchronizes clean URLs, history, and pixel tracking
  const handleNavigate = useCallback(
    (page: string, params: Record<string, any> = {}) => {
      // Normalize defensive slash/hyphen variants for DEV routes
      const rawNormalized = String(page || '').trim().replace(/^\/+/, '');
      const normalizedPage =
        rawNormalized === 'dev/quickwipe-native'
          ? 'dev-quickwipe-native'
          : rawNormalized === 'dev/sp6-native'
          ? 'dev-sp6-native'
          : rawNormalized === 'dev/learning-kit-native'
          ? 'dev-learning-kit-native'
          : rawNormalized === 'dev/quickwipe-pilot'
          ? 'dev-quickwipe-pilot'
          : rawNormalized === 'dev/crm-overview-preview'
          ? 'dev-crm-overview-preview'
          : rawNormalized || 'home';

      setCurrentRoute(normalizedPage);
      setRouteParams(params);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Determine clean URL path
      let path = '/';
      if (normalizedPage === 'product') {
        const slug = params.slug || params.id || '';
        path = `/product/${slug}`;
      } else if (normalizedPage === 'offer') {
        const slug = params.slug || '';
        path = `/offers/${slug}`;
      } else if (normalizedPage === 'category') {
        const slug = params.slug || params.categoryId || '';
        path = `/category/${slug}`;
      } else if (normalizedPage === 'dev-quickwipe-native') {
        path = '/dev/quickwipe-native';
      } else if (normalizedPage === 'dev-sp6-native') {
        path = '/dev/sp6-native';
      } else if (normalizedPage === 'dev-learning-kit-native') {
        path = '/dev/learning-kit-native';
      } else if (normalizedPage === 'dev-quickwipe-pilot') {
        path = '/dev/quickwipe-pilot';
      } else if (normalizedPage === 'dev-crm-overview-preview') {
        path = '/dev/crm-overview-preview';
      } else if (normalizedPage === 'admin-dashboard' || normalizedPage === 'admin-login') {
        path = '/admin';
      } else if (normalizedPage !== 'home') {
        path = `/${normalizedPage}`;
      }

      // Update browser URL seamlessly preserving UTM parameters
      try {
        const currentUrl = new URL(window.location.href);
        currentUrl.pathname = path;

        // Keep hash in sync for instant #admin access if requested
        if (normalizedPage === 'admin-dashboard' || normalizedPage === 'admin-login') {
          currentUrl.hash = '#admin';
        } else if (currentUrl.hash === '#admin') {
          currentUrl.hash = '';
        }

        window.history.pushState(null, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
      } catch {
        window.history.pushState(null, '', path);
      }
    },
    []
  );

  // Find active product for product detail route (published products ONLY; no silent fallback to another product)
  const activeProduct = (() => {
    if (currentRoute !== 'product') return null;
    const target = String(routeParams.slug || routeParams.id || '').trim().toLowerCase();
    if (!target) return null;
    const publishedProducts = products.filter((p) => p.status === 'published');
    return (
      publishedProducts.find(
        (p) =>
          p.slug.toLowerCase() === target ||
          p.id.toLowerCase() === target ||
          (p.sku && p.sku.toLowerCase() === target)
      ) ||
      INITIAL_PRODUCTS.filter((p) => p.status === 'published').find(
        (p) =>
          p.slug.toLowerCase() === target ||
          p.id.toLowerCase() === target ||
          (p.sku && p.sku.toLowerCase() === target)
      ) ||
      null
    );
  })();

  // Render Page Content
  const renderContent = () => {
    if (isLoading) {
      return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-4">
          <div className="w-12 h-12 rounded-full border-4 border-[#F5A623] border-t-transparent animate-spin" />
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">
            Loading Boricart Everyday Solutions...
          </p>
        </div>
      );
    }

    switch (currentRoute) {
      case 'home':
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'shop':
        return (
          <ShopPage
            products={products}
            categories={categories}
            initialSearch={routeParams.search || ''}
            initialCollection={routeParams.collection}
            initialFilter={routeParams.filter}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'category':
        return (
          <ShopPage
            products={products}
            categories={categories}
            initialCategory={routeParams.categoryId || routeParams.slug}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'product':
        if (!activeProduct) {
          return (
            <div className="py-20 text-center space-y-3">
              <p className="text-gray-500 text-sm font-medium">Product not found.</p>
              <button
                onClick={() => handleNavigate('shop')}
                className="px-5 py-2.5 bg-[#F5A623] text-black font-bold rounded-xl text-xs"
              >
                Return to All Products
              </button>
            </div>
          );
        }
        return (
          <ProductDetailPage
            product={activeProduct}
            allProducts={products}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
            deliveryFee={settings.deliveryFee}
            settings={settings}
          />
        );

      case 'cart':
        return (
          <CartPage
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
            deliveryFee={settings.deliveryFee}
            freeDeliveryThreshold={settings.freeDeliveryThreshold}
            settings={settings}
          />
        );

      case 'checkout':
        return (
          <CheckoutPage
            onNavigate={handleNavigate}
            deliveryFee={settings.deliveryFee}
            freeDeliveryThreshold={settings.freeDeliveryThreshold}
            settings={settings}
          />
        );

      case 'order-confirmation':
        return (
          <OrderConfirmationPage
            order={routeParams.order || null}
            lookupToken={routeParams.lookupToken}
            isDuplicate={Boolean(routeParams.isDuplicate)}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'contact':
        return (
          <ContactPage
            settings={settings}
            whatsappNumber={settings.whatsappNumber}
            supportEmail={settings.supportEmail}
          />
        );

      case 'about':
        return (
          <AboutPage
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'delivery-policy':
        return (
          <PolicyPages
            settings={settings}
            initialPolicy="delivery"
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'terms':
        return (
          <PolicyPages
            settings={settings}
            initialPolicy="terms"
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'privacy':
        return (
          <PolicyPages
            settings={settings}
            initialPolicy="privacy"
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'admin-login':
        return <AdminLogin onNavigate={handleNavigate} />;

      case 'admin-dashboard':
        if (authLoading) {
          return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-3">
              <div className="w-10 h-10 rounded-full border-4 border-[#F5A623] border-t-transparent animate-spin" />
              <p className="text-xs font-bold text-gray-500">Verifying staff session...</p>
            </div>
          );
        }
        if (!isAdmin || !user) {
          return <AdminLogin onNavigate={handleNavigate} />;
        }
        return (
          <AdminDashboard
            products={products}
            categories={categories}
            orders={orders}
            settings={settings}
            onRefreshData={() => loadData(true)}
            onNavigate={handleNavigate}
          />
        );

      case 'offer':
        return (
          <NativeBundleOfferPage
            slug={String(routeParams.slug || '')}
            products={products}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'dev-quickwipe-pilot':
        if (import.meta.env.DEV) {
          return <DevQuickWipePilotPage onNavigate={handleNavigate} />;
        }
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'dev-quickwipe-native':
        if (import.meta.env.DEV) {
          return <DevQuickWipeNativeTestPage onNavigate={handleNavigate} />;
        }
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'dev-sp6-native':
        if (import.meta.env.DEV) {
          return <DevSp6NativeTestPage onNavigate={handleNavigate} />;
        }
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'dev-learning-kit-native':
        if (import.meta.env.DEV) {
          return <DevLearningKitNativeTestPage onNavigate={handleNavigate} />;
        }
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      case 'dev-crm-overview-preview':
        if (import.meta.env.DEV) {
          return <DevCrmOverviewPreviewPage onNavigate={handleNavigate} />;
        }
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );

      default:
        return (
          <HomePage
            products={products}
            categories={categories}
            homepageBanners={homepageBanners}
            homepageCategories={homepageCategories}
            bannersSource={bannersSource}
            bannersError={bannersError}
            settings={settings}
            onNavigate={handleNavigate}
            whatsappNumber={settings.whatsappNumber}
          />
        );
    }
  };

  const isAdminView = currentRoute === 'admin-dashboard';
  const isDevPilotView =
    currentRoute === 'dev-quickwipe-pilot' ||
    currentRoute === 'dev-quickwipe-native' ||
    currentRoute === 'dev-sp6-native' ||
    currentRoute === 'dev-learning-kit-native' ||
    currentRoute === 'dev-crm-overview-preview';
  const isOfferLandingView = currentRoute === 'offer';
  const isProductSalesPageView = currentRoute === 'product';
  const showStoreHeaderFooter =
    !isAdminView && !isProductSalesPageView && !isDevPilotView && !isOfferLandingView;

  return (
    <div className="min-h-screen flex flex-col bg-white">
      {/* Customer Header (Hidden in Admin Dashboard and Product Sales Landing Page) */}
      {showStoreHeaderFooter && (
        <Header
          categories={categories}
          products={products}
          currentRoute={currentRoute}
          onNavigate={handleNavigate}
          whatsappNumber={settings.whatsappNumber}
          settings={settings}
        />
      )}

      {/* Main Content Area */}
      <main className="flex-1">{renderContent()}</main>

      {/* Customer Footer (Hidden in Admin Dashboard and Product Sales Landing Page) */}
      {showStoreHeaderFooter && (
        <Footer
          categories={categories}
          onNavigate={handleNavigate}
          whatsappNumber={settings.whatsappNumber}
          supportEmail={settings.supportEmail}
          settings={settings}
        />
      )}

      {/* Slide-in Shopping Cart Drawer */}
      <CartDrawer
        onNavigate={handleNavigate}
        whatsappNumber={settings.whatsappNumber}
        freeDeliveryThreshold={settings.freeDeliveryThreshold}
        settings={settings}
      />

      {/* Floating WhatsApp Support Button (Customer facing) */}
      {showStoreHeaderFooter && (
        <WhatsAppButton
          phone={settings.whatsappNumber}
          variant="floating"
        />
      )}

      {/* Fixed Bottom Mobile Navigation Bar */}
      {showStoreHeaderFooter && (
        <MobileBottomBar
          currentRoute={currentRoute}
          onNavigate={handleNavigate}
          onOpenSearch={() => handleNavigate('shop')}
        />
      )}

      {/* Cart Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 left-6 z-50 bg-[#222222] text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2">
          <span>{toastMessage}</span>
          <button
            onClick={() => {
              clearToast();
              handleNavigate('cart');
            }}
            className="text-[#F5A623] font-bold hover:underline cursor-pointer"
          >
            View Cart
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WishlistProvider>
        <CartProvider>
          <MainApp />
        </CartProvider>
      </WishlistProvider>
    </AuthProvider>
  );
}
