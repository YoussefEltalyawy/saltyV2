import { toMetaContentId } from '~/lib/meta';

/** What an add-to-cart added, in the shape Meta's events use. */
export type AddedToCart = {
  content_type: 'product';
  content_ids: string[];
  contents: Array<{ id: string; quantity: number; item_price: number }>;
  value: number;
  currency: string;
};

/**
 * Describes the lines just added, priced from the cart Shopify returned, so
 * bundles count every item and their discounts. Undefined when none of the
 * lines made it into the cart.
 */
export function describeAddedLines(
  cart: any,
  lines: Array<{ merchandiseId: string; quantity?: number | null }>,
): AddedToCart | undefined {
  const cartLines: any[] = cart?.lines?.nodes ?? [];
  let currency: string | undefined;

  const contents = lines.flatMap((line) => {
    const cartLine = cartLines.find(
      (candidate) => candidate?.merchandise?.id === line.merchandiseId,
    );
    const total = cartLine?.cost?.totalAmount;
    if (!total || !cartLine.quantity) return [];
    currency = total.currencyCode;
    return [
      {
        id: toMetaContentId(line.merchandiseId) as string,
        quantity: line.quantity ?? 1,
        item_price: roundMoney(Number(total.amount) / cartLine.quantity),
      },
    ];
  });

  if (!contents.length || !currency) return undefined;

  return {
    content_type: 'product',
    content_ids: [...new Set(contents.map((item) => item.id))],
    contents,
    value: roundMoney(
      contents.reduce((sum, item) => sum + item.item_price * item.quantity, 0),
    ),
    currency,
  };
}

function roundMoney(amount: number) {
  return Math.round(amount * 100) / 100;
}
