import { Analytics, getShopAnalytics, useNonce } from '@shopify/hydrogen';
import { type LoaderFunctionArgs } from '@shopify/remix-oxygen';
import {
  Outlet,
  useRouteError,
  isRouteErrorResponse,
  type ShouldRevalidateFunction,
  Links,
  Meta,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from 'react-router';
import { useState, useEffect } from 'react';
import { FOOTER_QUERY, HEADER_QUERY } from '~/lib/fragments';
import { LOCK_PAGE_QUERY } from '~/graphql/lockQuery';
import { NEWSLETTER_METAOBJECT_QUERY, parseNewsletterMetaobject } from '~/lib/graphql/newsletter';
import { ANNOUNCEMENT_METAOBJECTS_QUERY, parseAnnouncementMetaobjects } from '~/lib/graphql/announcement';
import resetStyles from '~/styles/reset.css?url';
import appStyles from '~/styles/app.css?url';
import tailwindCss from './styles/tailwind.css?url';
import { PageLayout } from './components/PageLayout';
import { Aside } from './components/Aside';
import { HeaderAnimationProvider } from './components/HeaderAnimationContext';
import { LockScreen } from '~/components/LockScreen';
import { safeLocalStorage } from '~/lib/localStorage';
import { NewsletterPopup } from '~/components/NewsletterPopup';
import { NewsletterPopupProvider } from '~/components/NewsletterPopupContext';
import { useNewsletterPopup } from '~/hooks/useNewsletterPopup';
import { MetaPixel } from '~/components/MetaPixel';
import {
  MicrosoftClarity,
  ClarityAnalytics,
} from '~/components/MicrosoftClarity';
import { ShopifyAnalyticsCookies } from '~/components/ShopifyAnalyticsCookies';
import { normalizeCheckoutDomain } from '~/lib/checkoutDomain';

export type RootLoader = typeof loader;

/**
 * This is important to avoid re-fetching root queries on sub-navigations
 */
export const shouldRevalidate: ShouldRevalidateFunction = ({
  formMethod,
  currentUrl,
  nextUrl,
}) => {
  // revalidate when a mutation is performed e.g add to cart, login...
  if (formMethod && formMethod !== 'GET') return true;

  // revalidate when manually revalidating via useRevalidator
  if (currentUrl.toString() === nextUrl.toString()) return true;

  // Defaulting to no revalidation for root loader data to improve performance.
  // When using this feature, you risk your UI getting out of sync with your server.
  // Use with caution. If you are uncomfortable with this optimization, update the
  // line below to `return defaultShouldRevalidate` instead.
  // For more details see: https://remix.run/docs/en/main/route/should-revalidate
  return false;
};

/**
 * The main and reset stylesheets are added in the Layout component
 * to prevent a bug in development HMR updates.
 *
 * This avoids the "failed to execute 'insertBefore' on 'Node'" error
 * that occurs after editing and navigating to another page.
 *
 * It's a temporary fix until the issue is resolved.
 * https://github.com/remix-run/remix/issues/9242
 */
export function links() {
  return [
    {
      rel: 'preconnect',
      href: 'https://cdn.shopify.com',
    },
    {
      rel: 'preconnect',
      href: 'https://shop.app',
    },
    {
      rel: 'preconnect',
      href: 'https://fonts.googleapis.com',
    },
    {
      rel: 'preconnect',
      href: 'https://fonts.gstatic.com',
      crossOrigin: 'anonymous',
    },
    { rel: 'icon', type: 'image/png', href: '/black-logo.png' },
  ];
}

export async function loader(args: LoaderFunctionArgs) {
  // Start fetching non-critical data without blocking time to first byte
  const deferredData = loadDeferredData(args);

  // Await the critical data required to render initial state of the page
  const criticalData = await loadCriticalData(args);

  const { storefront, env } = args.context;

  return {
    ...deferredData,
    ...criticalData,
    publicStoreDomain: env.PUBLIC_STORE_DOMAIN,
    // Keep the browser pixel and the server-side CAPI on the same pixel ID.
    metaPixelId:
      (env as any).META_PIXEL_ID ||
      (env as any).PUBLIC_META_PIXEL_ID ||
      '1269815641476314',
    clarityProjectId:
      env.PUBLIC_CLARITY_PROJECT_ID ||
      (env as any).CLARITY_PROJECT_ID ||
      'zpf82jleq8',
    shop: getShopAnalytics({
      storefront,
      publicStorefrontId: env.PUBLIC_STOREFRONT_ID,
    }),
    consent: {
      checkoutDomain:
        normalizeCheckoutDomain(env.PUBLIC_CHECKOUT_DOMAIN) ||
        normalizeCheckoutDomain(env.PUBLIC_STORE_DOMAIN),
      storefrontAccessToken: env.PUBLIC_STOREFRONT_API_TOKEN,
      withPrivacyBanner: true,
      // localize the privacy banner
      country: args.context.storefront.i18n.country,
      language: args.context.storefront.i18n.language,
    },
  };
}

/**
 * Load data necessary for rendering content above the fold. This is the critical data
 * needed to render the page. If it's unavailable, the whole page should 400 or 500 error.
 */
async function loadCriticalData({ context, request }: LoaderFunctionArgs) {
  const { storefront } = context;

  const [header, browseCollections, browseCategories, lockData, newsletterData, announcementData] = await Promise.all([
    storefront.query(HEADER_QUERY, {
      cache: storefront.CacheLong(),
      variables: {
        headerMenuHandle: 'main-menu', // Adjust to your header menu handle
      },
    }),
    storefront.query(FOOTER_QUERY, {
      cache: storefront.CacheNone(),
      variables: {
        footerMenuHandle: 'browse-collections', // Menu handle for browse collections
      },
    }),
    storefront.query(FOOTER_QUERY, {
      cache: storefront.CacheNone(),
      variables: {
        footerMenuHandle: 'browse-categories', // Menu handle for browse categories
      },
    }),
    storefront.query(LOCK_PAGE_QUERY, {
      cache: storefront.CacheNone()
    }),
    storefront.query(NEWSLETTER_METAOBJECT_QUERY, {
      variables: {
        handle: 'join-the-salty-club',
        type: 'marketing',
        country: storefront.i18n.country,
        language: storefront.i18n.language,
      },
      cache: storefront.CacheShort(),
    }).catch((error) => {
      // Log query errors, but don't throw them so the page can still render
      console.error('Error fetching newsletter metafield:', error);
      console.error('Error details:', JSON.stringify(error, null, 2));
      return null;
    }),
    storefront.query(ANNOUNCEMENT_METAOBJECTS_QUERY, {
      variables: {
        country: storefront.i18n.country,
        language: storefront.i18n.language,
      },
      cache: storefront.CacheShort(),
    }).catch((error) => {
      // Announcements are non-critical — hide the bar instead of erroring.
      console.error('Error fetching announcements:', error);
      return null;
    }),
    // Add other queries here, so that they are loaded in parallel
  ]);

  const metafields = lockData?.page?.metafields || [];

  const url = new URL(request.url);
  const isLockPage = url.pathname.endsWith('/pages/lock-with-password');

  const storeLockedMetafield = metafields.find((m: any) => m && m.key === 'store_locked');
  let storeLocked = isLockPage || storeLockedMetafield?.value === 'true';
  
  let storePassword = metafields.find((m: any) => m && m.key === 'store_password')?.value || '';
  if (isLockPage && storePassword.trim() === '') {
    storePassword = 'test'; // Ensure password is set so the overlay renders
  }

  // Ensure lock status triggers securely via session and matches the current password
  const { session } = context;
  const unlockedPassword = session.get('unlockedPassword');
  const hasAccess = unlockedPassword === storePassword && storePassword.trim() !== '';
  const isLockedServer = storeLocked && !hasAccess;

  // Extract new customizable metafields
  const backgroundImageMetafield = metafields.find((m: any) => m && m.key === 'background_image');

  // Try different ways to access the image URL
  let backgroundImageUrl = null;
  if (backgroundImageMetafield) {
    // Try MediaImage reference first
    if (backgroundImageMetafield.reference?.image?.url) {
      backgroundImageUrl = backgroundImageMetafield.reference.image.url;
    }
    // Try direct reference (some image metafields might have the image directly on reference)
    else if (backgroundImageMetafield.reference?.url) {
      backgroundImageUrl = backgroundImageMetafield.reference.url;
    }
    // Try value as URL string
    else if (backgroundImageMetafield.value && typeof backgroundImageMetafield.value === 'string') {
      backgroundImageUrl = backgroundImageMetafield.value;
    }
  }

  const titleMetafield = metafields.find((m: any) => m && m.key === 'title');
  const title = titleMetafield?.value || null;
  const descriptionMetafield = metafields.find((m: any) => m && m.key === 'description');
  const description = descriptionMetafield?.value || null;
  const dropDateMetafield = metafields.find((m: any) => m && m.key === 'drop_date');
  const dropDate = dropDateMetafield?.value || null;

  const newsletter = newsletterData?.metaobject
    ? parseNewsletterMetaobject(newsletterData.metaobject)
    : null;

  const announcements = parseAnnouncementMetaobjects(announcementData);

  return {
    header,
    browseCollections,
    browseCategories,
    announcements,
    isLockedServer,
    backgroundImageUrl,
    lockTitle: title,
    lockDescription: description,
    dropDate,
    newsletter
  };
}

/**
 * Load data for rendering content below the fold. This data is deferred and will be
 * fetched after the initial page load. If it's unavailable, the page should still 200.
 * Make sure to not throw any errors here, as it will cause the page to 500.
 */
function loadDeferredData({ context }: LoaderFunctionArgs) {
  const { storefront, customerAccount, cart } = context;

  // defer the footer query (below the fold)
  const footer = storefront
    .query(FOOTER_QUERY, {
      cache: storefront.CacheLong(),
      variables: {
        footerMenuHandle: 'footer', // Adjust to your footer menu handle
      },
    })
    .catch((error) => {
      // Log query errors, but don't throw them so the page can still render
      console.error(error);
      return null;
    });
  return {
    cart: cart.get(),
    isLoggedIn: customerAccount.isLoggedIn(),
    footer,
  };
}

export function Layout({ children }: { children?: React.ReactNode }) {
  const nonce = useNonce();
  const data = useRouteLoaderData<RootLoader>('root');
  const {
    isOpen: isNewsletterOpen,
    openPopup: openNewsletterPopup,
    closePopup: closeNewsletterPopup,
  } = useNewsletterPopup();

  // If data isn't loaded yet
  if (!data) {
    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <link rel="stylesheet" href={tailwindCss}></link>
          <link rel="stylesheet" href={resetStyles}></link>
          <link rel="stylesheet" href={appStyles}></link>
          <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@200..800&display=swap" rel="stylesheet"></link>
          <Meta />
          <Links />
        </head>
        <body>
          <ScrollRestoration nonce={nonce} />
          <Scripts nonce={nonce} />
        </body>
      </html>
    );
  }

  const isLocked = data.isLockedServer;
  const metaPixelId = String(data?.metaPixelId ?? '').replace(/[^0-9]/g, '');

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        {metaPixelId ? (
          <>
            <meta name="facebook-pixel-id" content={metaPixelId} />
            <script
              src="/meta-pixel.js?v=6"
              nonce={nonce}
              // React strips the nonce attribute from the DOM before hydrating,
              // so it always looks like an extra server attribute.
              suppressHydrationWarning
            />
          </>
        ) : null}
        <link rel="stylesheet" href={tailwindCss}></link>
        <link rel="stylesheet" href={resetStyles}></link>
        <link rel="stylesheet" href={appStyles}></link>
        <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@200..800&display=swap" rel="stylesheet"></link>
        <Meta />
        <Links />
      </head>
      <body>
        {/* Meta Pixel */}
        <MetaPixel pixelId={metaPixelId} nonce={nonce} />
        {/* Microsoft Clarity */}
        <MicrosoftClarity projectId={data.clarityProjectId} nonce={nonce} />
        <NewsletterPopupProvider
          openPopup={openNewsletterPopup}
          closePopup={closeNewsletterPopup}
        >
          {isLocked ? (
            <LockScreen
              backgroundImageUrl={data.backgroundImageUrl}
              title={data.lockTitle}
              description={data.lockDescription}
              dropDate={data.dropDate}
            />
          ) : (
            data ? (
              <Analytics.Provider
                cart={data.cart}
                shop={data.shop}
                consent={data.consent}
              >
                {/* Restores the Shopify visitor/visit cookies that Hydrogen
                    scopes to a domain the browser rejects on custom domains
                    and preview environments. */}
                <ShopifyAnalyticsCookies />
                <ClarityAnalytics projectId={data.clarityProjectId} />
                <PageLayout {...data}>{children}</PageLayout>
              </Analytics.Provider>
            ) : (
              <HeaderAnimationProvider>
                <Aside.Provider>{children}</Aside.Provider>
              </HeaderAnimationProvider>
            )
          )}
          {!isLocked && (
            <NewsletterPopup
              isOpen={isNewsletterOpen}
              onClose={closeNewsletterPopup}
              newsletterData={data?.newsletter}
            />
          )}
        </NewsletterPopupProvider>
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  let errorMessage = 'Unknown error';
  let errorStatus = 500;

  if (isRouteErrorResponse(error)) {
    errorMessage = error?.data?.message ?? error.data;
    errorStatus = error.status;
  } else if (error instanceof Error) {
    errorMessage = error.message;
  }

  return (
    <div className="route-error">
      <h1>Oops</h1>
      <h2>{errorStatus}</h2>
      {errorMessage && (
        <fieldset>
          <pre>{errorMessage}</pre>
        </fieldset>
      )}
    </div>
  );
}
