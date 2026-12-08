export type MetaobjectLinkType = 'collection' | 'bundles';
export const BUNDLES_PATH = '/bundles';

/** Values come from a Shopify single-line-text choice field ("Collection" / "Bundles page"). */
export function parseLinkType(value: unknown): MetaobjectLinkType {
  return String(value ?? '').trim().toLowerCase().includes('bundle')
    ? 'bundles'
    : 'collection';
}

export function resolveMetaobjectLink(
  linkType: MetaobjectLinkType | undefined,
  collectionHandle: string | undefined,
): string | null {
  if (linkType === 'bundles') return BUNDLES_PATH;
  return collectionHandle ? `/collections/${collectionHandle}` : null;
}
