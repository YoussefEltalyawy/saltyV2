import { type FetcherWithComponents } from 'react-router';
import { CartForm, type OptimisticCartLineInput } from '@shopify/hydrogen';
import { generateEventId } from '~/components/MetaPixel';
import { trackEvent } from '~/lib/trackEvent';
import type { AddedToCart } from '~/lib/addedToCart';
import { getMarketingConsent } from '~/lib/marketingConsent';
import { useEffect, useRef, type MutableRefObject } from 'react';

type PendingAdd = { eventId: string; previousData: unknown };

/** Reports AddToCart once Shopify confirms the items are in the cart. */
function AddToCartTracker({
  fetcher,
  pending,
}: {
  fetcher: FetcherWithComponents<any>;
  pending: MutableRefObject<PendingAdd | null>;
}) {
  const { state, data } = fetcher;

  useEffect(() => {
    const add = pending.current;
    if (state === 'submitting' || !add || data === add.previousData) return;
    pending.current = null;

    const added: AddedToCart | undefined = data?.analytics?.addedToCart;
    if (added) trackEvent('AddToCart', added, add.eventId);
  }, [state, data, pending]);

  return null;
}

export function AddToCartButton({
  analytics,
  children,
  disabled,
  lines,
  onClick,
  discountCode,
}: {
  analytics?: unknown;
  children: React.ReactNode;
  disabled?: boolean;
  lines: Array<OptimisticCartLineInput>;
  onClick?: () => void;
  discountCode?: string;
}) {
  const analyticsInputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<PendingAdd | null>(null);
  return (
    <CartForm
      route="/cart"
      inputs={{ lines, discountCode }}
      action={CartForm.ACTIONS.LinesAdd}
    >
      {(fetcher: FetcherWithComponents<any>) => {
        const isSubmitting = fetcher.state !== 'idle';

        return (
          <>
            <AddToCartTracker fetcher={fetcher} pending={pending} />
            <input
              name="analytics"
              type="hidden"
              ref={analyticsInputRef}
              value={JSON.stringify(analytics)}
            />
            <button
              type="submit"
              onClick={() => {
                // Shared with the server-side event, so Meta counts the pair
                // once. Left out when the visitor declined marketing.
                const eventId = generateEventId();
                if (
                  analyticsInputRef.current &&
                  getMarketingConsent() !== false
                ) {
                  analyticsInputRef.current.value = JSON.stringify({
                    event_id: eventId,
                  });
                }
                pending.current = { eventId, previousData: fetcher.data };
                onClick?.();
              }}
              disabled={disabled ?? isSubmitting}
              className="w-full"
            >
              {isSubmitting ? (
                <span className="block w-full text-center py-3 px-6 rounded-lg tracking-wide text-base font-medium transition-all duration-200 bg-gray-600 text-white cursor-not-allowed">
                  <div className="flex items-center justify-center gap-2">
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    Adding to cart...
                  </div>
                </span>
              ) : (
                children
              )}
            </button>
          </>
        );
      }}
    </CartForm>
  );
}
