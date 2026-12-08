const PUBLIC_ORIGIN = 'https://funds4lagoslife.ai.studio';
const OG_IMAGE_PATH = '/src/assets/images/funds4lagoslife_og_card_1796387364584.jpg';

interface RouteSeoMeta {
  title: string;
  description: string;
  robots: string;
}

const ROUTE_META: Record<string, RouteSeoMeta> = {
  '/': {
    title: 'Funds4LagosLife – Buy & Sell Lagos Life Game Funds',
    description:
      'Buy and sell Lagos Life game funds in Nigeria at verified naira rates. Fast bank transfer checkout, live order tracking, daily drops, and instant support.',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  },
  '/refund-policy': {
    title: 'Refund Policy – Funds4LagosLife',
    description:
      'Read the Funds4LagosLife refund policy for Lagos Life game fund orders, verified return instructions, and 10 to 30 minute naira refund processing.',
    robots: 'index, follow',
  },
  '/admin': {
    title: 'Admin Desk – Funds4LagosLife',
    description: 'Funds4LagosLife order, sell desk, and support ticket management.',
    robots: 'noindex, nofollow',
  },
};

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(url: string) {
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export function applyRouteSeo(pathname: string) {
  const normalized = pathname.replace(/\/$/, '') || '/';
  const meta = ROUTE_META[normalized] || ROUTE_META['/'];
  const canonicalUrl = `${PUBLIC_ORIGIN}${normalized === '/' ? '/' : normalized}`;
  const ogImageUrl = `${PUBLIC_ORIGIN}${OG_IMAGE_PATH}`;

  document.title = meta.title;
  upsertMetaTag('name', 'description', meta.description);
  upsertMetaTag('name', 'robots', meta.robots);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:title', meta.title);
  upsertMetaTag('property', 'og:description', meta.description);
  upsertMetaTag('property', 'og:image', ogImageUrl);
  upsertMetaTag('name', 'twitter:title', meta.title);
  upsertMetaTag('name', 'twitter:description', meta.description);
  upsertMetaTag('name', 'twitter:image', ogImageUrl);
  upsertCanonical(canonicalUrl);
}
