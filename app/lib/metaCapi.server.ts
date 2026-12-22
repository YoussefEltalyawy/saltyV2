export type MetaCapiEvent = {
  event_name: string;
  event_time?: number; // seconds
  event_id?: string;
  event_source_url?: string;
  action_source?: 'website';
  user_data?: {
    client_user_agent?: string;
    client_ip_address?: string;
    fbp?: string;
    fbc?: string;
  };
  custom_data?: Record<string, any> & {
    currency?: string;
    value?: number;
    content_type?: string;
    content_ids?: string[];
    contents?: Array<{ id: string; quantity?: number; item_price?: number }>;
  };
};

/**
 * Browser details of the shopper making `request`, which Meta uses to match
 * the event to a person.
 */
export function getShopperData(
  request: Request,
): NonNullable<MetaCapiEvent['user_data']> {
  const { headers } = request;
  const cookies = headers.get('cookie') ?? '';
  const readCookie = (name: string) =>
    cookies.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1];

  return {
    client_user_agent: headers.get('user-agent') ?? undefined,
    client_ip_address:
      headers.get('oxygen-buyer-ip') ||
      headers.get('cf-connecting-ip') ||
      headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      undefined,
    fbp: readCookie('_fbp'),
    fbc: readCookie('_fbc'),
  };
}

/**
 * Sends one event to Meta's Conversions API. Returns undefined when the store
 * has no access token configured.
 */
async function sendMetaCapiEvent(
  env: Env,
  event: MetaCapiEvent,
): Promise<Response | undefined> {
  const pixelId =
    env.META_PIXEL_ID || env.PUBLIC_META_PIXEL_ID || '1269815641476314';
  const accessToken = env.META_CAPI_ACCESS_TOKEN;
  if (!accessToken) return undefined;

  const testEventCode = env.META_CAPI_TEST_EVENT_CODE;
  const payload = {
    data: [
      {
        event_name: event.event_name,
        event_time: event.event_time || Math.floor(Date.now() / 1000),
        event_source_url: event.event_source_url,
        action_source: event.action_source || 'website',
        event_id: event.event_id,
        user_data: event.user_data,
        custom_data: event.custom_data || {},
      },
    ],
    access_token: accessToken,
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };

  const graphVersion = env.META_GRAPH_VERSION || 'v20.0';
  return fetch(
    `https://graph.facebook.com/${graphVersion}/${pixelId}/events`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

/**
 * Same as `sendMetaCapiEvent`, for callers that must not fail because of
 * tracking. Problems are logged so undelivered events are visible.
 */
export async function reportMetaCapiEvent(env: Env, event: MetaCapiEvent) {
  try {
    const response = await sendMetaCapiEvent(env, event);
    if (response && !response.ok) {
      console.error(
        `Meta CAPI rejected ${event.event_name}: ${response.status} ${await response.text()}`,
      );
    }
  } catch (error) {
    console.error(`Meta CAPI failed for ${event.event_name}:`, error);
  }
}
