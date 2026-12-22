/**
 * Marketing consent, as decided by Shopify's Customer Privacy API. Outside
 * regions that require consent it allows marketing without showing a banner.
 */

const CONSENT_EVENTS = [
  // Hydrogen: the API is loaded and the visitor's current choice is known.
  'shopifyCustomerPrivacyApiLoaded',
  // Shopify: the visitor made or changed a choice.
  'visitorConsentCollected',
];

// The API does not load on the lock screen or when it is blocked. Pixels then
// start without it rather than never.
const CONSENT_TIMEOUT_MS = 2500;

/** `undefined` until Shopify's Customer Privacy API has loaded. */
export function getMarketingConsent(): boolean | undefined {
  try {
    const privacy = (window as any).Shopify?.customerPrivacy;
    return typeof privacy?.marketingAllowed === 'function'
      ? Boolean(privacy.marketingAllowed())
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Calls `onChange` once consent is known (or `undefined` after the timeout),
 * then again every time the visitor's choice changes. Returns a cleanup.
 */
export function watchMarketingConsent(
  onChange: (allowed: boolean | undefined) => void,
) {
  let reported = false;
  let last: boolean | undefined;

  const report = () => {
    const allowed = getMarketingConsent();
    if (reported && allowed === last) return;
    reported = true;
    last = allowed;
    onChange(allowed);
  };

  const timeout = window.setTimeout(() => {
    if (!reported) report();
  }, CONSENT_TIMEOUT_MS);
  for (const event of CONSENT_EVENTS) document.addEventListener(event, report);

  return () => {
    window.clearTimeout(timeout);
    for (const event of CONSENT_EVENTS) {
      document.removeEventListener(event, report);
    }
  };
}
