import { useEffect, useRef } from 'react';
import { useAnalytics, useNonce } from '@shopify/hydrogen';

type MicrosoftClarityProps = {
  projectId: string;
  nonce?: string;
};

type ClarityFn = ((...args: any[]) => void) & {
  q?: any[];
};

declare global {
  interface Window {
    clarity?: ClarityFn;
    __clarityLoadedId?: string;
  }
}

const CONSENT_EVENTS = [
  'visitorConsentCollected',
  'consentTrackingApiLoaded',
  'trackingConsentAccepted',
  'trackingConsentDeclined',
  'analyticsConsentAccepted',
  'analyticsConsentDeclined',
  'marketingConsentAccepted',
  'marketingConsentDeclined',
];

function ensureClarityStub() {
  if (typeof window === 'undefined') return;
  if (!window.clarity) {
    const clarity: ClarityFn = function (...args: any[]) {
      (clarity.q = clarity.q || []).push(args);
    };
    window.clarity = clarity;
  }
}

export function trackClarityEvent(eventName: string) {
  try {
    if (typeof window === 'undefined' || !eventName) return;
    ensureClarityStub();
    window.clarity?.('event', eventName);
  } catch {
    // swallow
  }
}

export function setClarityTag(key: string, value: string | string[]) {
  try {
    if (typeof window === 'undefined' || !key) return;
    if (Array.isArray(value)) {
      const cleaned = value.map((v) => String(v ?? '').trim()).filter(Boolean);
      if (!cleaned.length) return;
      ensureClarityStub();
      window.clarity?.('set', key, cleaned);
      return;
    }
    const cleaned = String(value ?? '').trim();
    if (!cleaned) return;
    ensureClarityStub();
    window.clarity?.('set', key, cleaned);
  } catch {
    // swallow
  }
}

function syncClarityConsentFromShopify() {
  if (typeof window === 'undefined') return;
  const privacy = (
    window as unknown as {
      Shopify?: {
        customerPrivacy?: {
          analyticsProcessingAllowed?: () => boolean;
          marketingAllowed?: () => boolean;
        };
      };
    }
  ).Shopify?.customerPrivacy;

  if (!privacy) return;

  const analyticsAllowed =
    typeof privacy.analyticsProcessingAllowed === 'function'
      ? privacy.analyticsProcessingAllowed()
      : undefined;
  const marketingAllowed =
    typeof privacy.marketingAllowed === 'function'
      ? privacy.marketingAllowed()
      : undefined;

  if (analyticsAllowed === undefined && marketingAllowed === undefined) return;

  ensureClarityStub();
  window.clarity?.('consentv2', {
    analytics_Storage: analyticsAllowed === false ? 'denied' : 'granted',
    ad_Storage: marketingAllowed === false ? 'denied' : 'granted',
  });
}

function inferPageType(rawUrl: string): string {
  try {
    const pathname = new URL(rawUrl, window.location.origin).pathname
      .replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i, '')
      .replace(/\/+$/, '');
    if (!pathname || pathname === '/') return 'home';
    if (pathname.startsWith('/products/')) return 'product';
    if (pathname.startsWith('/collections')) return 'collection';
    if (pathname.startsWith('/cart')) return 'cart';
    if (pathname.startsWith('/search')) return 'search';
    if (pathname.startsWith('/account')) return 'account';
    if (pathname.startsWith('/blogs')) return 'blog';
    if (pathname.startsWith('/pages/')) return 'page';
    return 'other';
  } catch {
    return 'other';
  }
}

/**
 * Loads Microsoft Clarity after React hydration so the scripts Clarity injects
 * into <head> never cause a hydration mismatch, while forwarding the CSP nonce
 * and syncing Shopify Customer Privacy consent.
 */
export function MicrosoftClarity({
  projectId,
  nonce: propNonce,
}: MicrosoftClarityProps) {
  const hookNonce = useNonce();
  const nonce = propNonce || hookNonce;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const cleanId = String(projectId ?? '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) return;

    if (window.__clarityLoadedId !== cleanId) {
      window.__clarityLoadedId = cleanId;
      ensureClarityStub();

      const script = document.createElement('script');
      script.async = true;
      script.src = `https://www.clarity.ms/tag/${cleanId}`;

      const scriptNonce =
        nonce ||
        document.querySelector('script[nonce]')?.getAttribute('nonce') ||
        (document.currentScript as HTMLScriptElement | null)?.nonce;
      if (scriptNonce) {
        script.setAttribute('nonce', scriptNonce);
        (script as any).nonce = scriptNonce;
      }

      document.head.appendChild(script);
    }

    syncClarityConsentFromShopify();
    for (const event of CONSENT_EVENTS) {
      document.addEventListener(event, syncClarityConsentFromShopify);
    }

    return () => {
      for (const event of CONSENT_EVENTS) {
        document.removeEventListener(event, syncClarityConsentFromShopify);
      }
    };
  }, [projectId, nonce]);

  return null;
}

/**
 * Subscribes to Hydrogen's Analytics.Provider event bus and forwards storefront
 * e-commerce events and tags to Microsoft Clarity for 1:1 Shopify app parity.
 */
export function ClarityAnalytics({ projectId }: { projectId: string }) {
  const { subscribe, register, shop } = useAnalytics();
  const subscribedRef = useRef(false);

  useEffect(() => {
    if (!projectId || typeof window === 'undefined') return;
    if (shop?.currency) setClarityTag('currency', shop.currency);
    if (shop?.acceptedLanguage) setClarityTag('language', shop.acceptedLanguage);
  }, [projectId, shop?.currency, shop?.acceptedLanguage]);

  useEffect(() => {
    if (!projectId || typeof window === 'undefined' || subscribedRef.current) {
      return;
    }
    subscribedRef.current = true;

    const { ready } = register('MicrosoftClarity');

    subscribe('page_viewed', (data) => {
      if (data?.url) {
        setClarityTag('page_type', inferPageType(data.url));
      }
      if (data?.shop?.currency) {
        setClarityTag('currency', data.shop.currency);
      }
      if (data?.shop?.acceptedLanguage) {
        setClarityTag('language', data.shop.acceptedLanguage);
      }
    });

    subscribe('product_viewed', (data) => {
      const product = data?.products?.[0];
      trackClarityEvent('ViewProduct');
      if (product) {
        if (product.title) setClarityTag('product_title', product.title);
        if (product.id) setClarityTag('product_id', product.id);
        if (product.price) setClarityTag('product_price', String(product.price));
        if (product.vendor) setClarityTag('product_vendor', product.vendor);
        if (product.variantTitle) {
          setClarityTag('variant_title', product.variantTitle);
        }
      }
    });

    subscribe('collection_viewed', (data) => {
      trackClarityEvent('ViewCollection');
      if (data?.collection?.handle) {
        setClarityTag('collection_handle', data.collection.handle);
      }
    });

    subscribe('search_viewed', (data) => {
      if (data?.searchTerm) {
        trackClarityEvent('Search');
        setClarityTag('search_term', data.searchTerm);
      }
    });

    subscribe('cart_viewed', (data) => {
      trackClarityEvent('ViewCart');
      if (data?.cart?.totalQuantity != null) {
        setClarityTag('cart_quantity', String(data.cart.totalQuantity));
      }
    });

    subscribe('product_added_to_cart', (data) => {
      trackClarityEvent('AddToCart');
      const title = data?.currentLine?.merchandise?.product?.title;
      if (title) setClarityTag('added_product', title);
      if (data?.cart?.totalQuantity != null) {
        setClarityTag('cart_quantity', String(data.cart.totalQuantity));
      }
    });

    subscribe('product_removed_from_cart', (data) => {
      trackClarityEvent('RemoveFromCart');
      if (data?.cart?.totalQuantity != null) {
        setClarityTag('cart_quantity', String(data.cart.totalQuantity));
      }
    });

    subscribe('custom_checkout_started', (data: any) => {
      trackClarityEvent('InitiateCheckout');
      const cart = data?.cart;
      if (cart?.totalQuantity != null) {
        setClarityTag('cart_quantity', String(cart.totalQuantity));
      }
      if (cart?.cost?.subtotalAmount?.amount != null) {
        setClarityTag(
          'checkout_value',
          String(cart.cost.subtotalAmount.amount),
        );
      }
      if (cart?.cost?.subtotalAmount?.currencyCode) {
        setClarityTag(
          'checkout_currency',
          String(cart.cost.subtotalAmount.currencyCode),
        );
      }
    });

    ready();
  }, [projectId, register, subscribe]);

  return null;
}
