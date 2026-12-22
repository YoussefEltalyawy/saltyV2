import { useEffect } from 'react';
import { watchMarketingConsent } from '~/lib/marketingConsent';

type TikTokPixelProps = {
  pixelId: string;
  nonce?: string;
};

declare global {
  interface Window {
    TiktokAnalyticsObject?: string;
    ttq?: any;
  }
}

const EVENTS_URL = 'https://analytics.tiktok.com/i18n/pixel/events.js';

// Method list from TikTok's base code. Calls are queued as [name, ...args]
// until events.js takes over the queue.
const METHODS = [
  'page',
  'track',
  'identify',
  'instances',
  'debug',
  'on',
  'off',
  'once',
  'ready',
  'alias',
  'group',
  'enableCookie',
  'disableCookie',
  'holdConsent',
  'revokeConsent',
  'grantConsent',
];

function addQueueMethods(target: any) {
  for (const method of METHODS) {
    target[method] = (...args: any[]) => {
      target.push([method, ...args]);
    };
  }
}

/**
 * TikTok's base code, minus the inline script. Everything lives on
 * `window.ttq`, separate from Meta's `window.fbq` and Shopify's analytics.
 */
function installTikTokStub(pixelId: string) {
  if (window.ttq) return;

  const ttq: any = [];
  addQueueMethods(ttq);

  const instanceQueue: any = [];
  instanceQueue._u = EVENTS_URL;
  ttq._i = { [pixelId]: instanceQueue };
  ttq._t = { [pixelId]: Date.now() };
  ttq._o = { [pixelId]: {} };
  ttq.instance = (id: string) => {
    const instance = ttq._i[id] || [];
    addQueueMethods(instance);
    return instance;
  };

  window.TiktokAnalyticsObject = 'ttq';
  window.ttq = ttq;

  // Landing page view. Later client-side navigations are reported by TikTok's
  // own history listener, so calling page() per route would double count them.
  ttq.page();
}

function loadTikTokEvents(pixelId: string, nonce?: string) {
  if (document.querySelector(`script[src^="${EVENTS_URL}"]`)) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = `${EVENTS_URL}?sdkid=${pixelId}&lib=ttq`;
  if (nonce) script.nonce = nonce;
  document.head.appendChild(script);
}

/**
 * Runs in an effect because events.js injects script tags, which would break
 * React hydration if it loaded earlier (same constraint as Meta's fbevents).
 */
export function TikTokPixel({ pixelId, nonce }: TikTokPixelProps) {
  useEffect(() => {
    if (!pixelId) return;
    installTikTokStub(pixelId);

    // Calls are only queued until events.js loads. Load it once marketing is
    // allowed, so nothing is sent or stored for a visitor who has not agreed.
    let revoked = false;
    return watchMarketingConsent((allowed) => {
      if (allowed === false) {
        // Only matters when the visitor withdraws consent after it loaded.
        if (document.querySelector(`script[src^="${EVENTS_URL}"]`)) {
          revoked = true;
          window.ttq.revokeConsent();
        }
        return;
      }
      if (revoked) {
        revoked = false;
        window.ttq.grantConsent();
      }
      loadTikTokEvents(pixelId, nonce);
    });
  }, [pixelId, nonce]);

  return null;
}

type MetaContent = { id: string; quantity?: number; item_price?: number };

/** Translates our Meta-shaped event params to TikTok's parameter names. */
function toTikTokParams(params: Record<string, any>) {
  const {
    content_ids: contentIds,
    contents,
    content_type: contentType,
    value,
    currency,
    ...rest
  } = params;

  const items: MetaContent[] =
    contents ?? (contentIds ?? []).map((id: string) => ({ id, quantity: 1 }));

  const clean: Record<string, any> = { ...rest };

  if (items.length) {
    clean.content_type = contentType;
    clean.contents = items.map(({ id, quantity = 1, item_price: itemPrice }) => {
      // With a single unit, the event value is that unit's price.
      const price =
        itemPrice ??
        (items.length === 1 && quantity === 1 ? value : undefined);
      return {
        content_id: id,
        quantity,
        ...(price != null ? { price } : {}),
      };
    });
  }

  if (Number.isFinite(value) && currency) {
    clean.value = value;
    clean.currency = currency;
  }

  return clean;
}

export function trackTikTokEvent(
  eventName: string,
  params: Record<string, any> = {},
  eventId?: string,
) {
  try {
    if (typeof window === 'undefined') return;
    window.ttq?.track(
      eventName,
      toTikTokParams(params),
      eventId ? { event_id: eventId } : undefined,
    );
  } catch {
    // Tracking must never break the storefront.
  }
}
