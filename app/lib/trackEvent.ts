import { trackPixelEvent } from '~/components/MetaPixel';
import { trackTikTokEvent } from '~/components/TikTokPixel';

/**
 * Sends a storefront event to Meta and TikTok. Params use Meta's shape; the
 * TikTok side translates them. Each tracker swallows its own errors, so one
 * failing never stops the other.
 *
 * InitiateCheckout and Purchase are missing on purpose: Shopify's checkout
 * already sends both to the same Meta pixel, so sending them from here would
 * count them twice. TikTok has no pixel at checkout, so CartSummary sends its
 * InitiateCheckout directly.
 */
export function trackEvent(
  eventName: 'ViewContent' | 'AddToCart' | 'Search' | 'Lead',
  params: Record<string, any>,
  eventId: string,
) {
  trackPixelEvent(eventName, params, eventId);
  trackTikTokEvent(eventName, params, eventId);
}
