/**
 * Page titles, meta tags and breadcrumbs, from what the API sends.
 *
 * Three endpoints carry SEO fields, each in its own shape:
 *
 *   buyerDashboard       response.metaDetails  {title, keywords, description}
 *   buyerServiceDetails  meta_title / meta_keywords / meta_desc, breadcrumbs[]
 *   categoryServiceList  response.metaDetails  {title, keywords, description,
 *                        breadcrumbs} — omitted when there are no results
 *
 * Everything here is plain data in, plain data out, so server pages and the
 * breadcrumb component share it.
 */
import { categoryParam, findCategory } from '@/lib/categories';

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://rental.legallyng.com').replace(
  /\/+$/,
  '',
);

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A sub-category within its parent, by id or slug. */
export const findSubcategory = (category, token) => {
  if (!token || !Array.isArray(category?.subcategories)) return null;
  const value = String(token);
  return (
    category.subcategories.find((sub) => String(sub?.id) === value) ??
    category.subcategories.find((sub) => sub?.slug && sub.slug === value) ??
    null
  );
};

/**
 * Where a category (or sub-category) is browsed. The only place the results
 * URL is spelled out for breadcrumbs and canonical links — change it here if
 * the URL scheme changes.
 *
 * @param {object} category
 * @param {object|null} [subcategory]
 */
export const categoryHref = (category, subcategory = null) => {
  const params = new URLSearchParams({ category: categoryParam(category) });
  if (subcategory) params.set('subcategory', String(subcategory.id));
  return `/search?${params.toString()}`;
};

/**
 * `{title, keywords, description}` with blanks as `""`.
 *
 * @param {object|null|undefined} raw
 */
export const toMetaDetails = (raw) => ({
  title: text(raw?.title),
  keywords: text(raw?.keywords),
  description: text(raw?.description),
});

/**
 * A Next.js `Metadata` object. API fields win; the fallbacks fill whatever the
 * API leaves blank.
 *
 * An API title is used **as is** (`absolute`): it already carries the brand —
 * "Legally Rental | Find Rental Properties in Nigeria" — so the layout's
 * "%s | Legally Rental" template would print the name twice. A fallback title
 * does go through the template.
 *
 * @param {object} args
 * @param {{title?: string, keywords?: string, description?: string}} [args.meta]
 * @param {string} [args.fallbackTitle]
 * @param {string} [args.fallbackDescription]
 * @param {string} [args.canonical]   Site-relative path.
 * @param {string[]} [args.images]
 * @returns {import('next').Metadata}
 */
export const buildMetadata = ({
  meta = {},
  fallbackTitle = '',
  fallbackDescription = '',
  canonical,
  images,
} = {}) => {
  const apiTitle = text(meta.title);
  const title = apiTitle ? { absolute: apiTitle } : fallbackTitle || undefined;
  const plainTitle = apiTitle || fallbackTitle;
  const description = text(meta.description) || fallbackDescription || undefined;
  const keywords = text(meta.keywords)
    .split(',')
    .map((keyword) => keyword.trim())
    .filter(Boolean);

  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(keywords.length ? { keywords } : {}),
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      ...(plainTitle ? { title: plainTitle } : {}),
      ...(description ? { description } : {}),
      ...(canonical ? { url: canonical } : {}),
      ...(images?.length ? { images } : {}),
    },
    twitter: {
      card: images?.length ? 'summary_large_image' : 'summary',
      ...(plainTitle ? { title: plainTitle } : {}),
      ...(description ? { description } : {}),
    },
  };
};

/**
 * An API URL -> a site-relative href this app can route.
 *
 * The API writes absolute production URLs; they are made relative so a link on
 * staging stays on staging. Off-site links are returned untouched.
 *
 * @param {string} url
 */
export const toSiteHref = (url) => {
  if (!url) return '';

  let parsed;
  try {
    parsed = new URL(url, SITE_URL);
  } catch {
    return '';
  }

  // Off-site links are left alone; any legallyng.com host is this site.
  const isOwnSite =
    parsed.origin === new URL(SITE_URL).origin || /(^|\.)legallyng\.com$/i.test(parsed.hostname);
  if (!isOwnSite) return url;

  return `${parsed.pathname}${parsed.search}` || '/';
};

/**
 * Breadcrumbs for a listing page.
 *
 * Starts from the API's `breadcrumbs` (Home › Property), adds the sub-category
 * when the API leaves it out and it can be resolved, and ends with the listing
 * itself as the current page. Built from the category tree alone if the API
 * sends none.
 *
 * @param {object} service  `toServiceDetailViewModel` output.
 * @param {Array<object>} categories
 * @returns {Array<{name: string, href?: string}>}
 */
export const serviceBreadcrumbs = (service, categories) => {
  const fromApi = (Array.isArray(service?.breadcrumbs) ? service.breadcrumbs : [])
    .filter((crumb) => text(crumb?.name))
    .map((crumb) => ({ name: text(crumb.name), href: toSiteHref(crumb.url) || undefined }));

  const category =
    findCategory(categories, service?.categorySlug) ?? findCategory(categories, service?.categoryId);
  const subcategory = findSubcategory(category, service?.subCategoryId);

  const crumbs = fromApi.length ? fromApi : [{ name: 'Home', href: '/' }];

  if (category && !crumbs.some((crumb) => crumb.name === category.name)) {
    crumbs.push({ name: category.name, href: categoryHref(category) });
  }

  if (subcategory && !crumbs.some((crumb) => crumb.name === subcategory.name)) {
    crumbs.push({ name: subcategory.name, href: categoryHref(category, subcategory) });
  }

  if (service?.name) crumbs.push({ name: service.name });

  return crumbs;
};

/**
 * `[{name, url}]` from the API -> `[{name, href}]`, the last entry being the
 * current page (no link). Anything that is not such an array — the list
 * endpoint sends a bare URL string today — gives `[]`.
 *
 * @param {unknown} raw
 */
const toCrumbs = (raw) => {
  if (!Array.isArray(raw)) return [];

  const crumbs = raw
    .filter((crumb) => text(crumb?.name))
    .map((crumb) => ({ name: text(crumb.name), href: toSiteHref(crumb.url) || undefined }));

  if (crumbs.length) crumbs[crumbs.length - 1] = { name: crumbs[crumbs.length - 1].name };
  return crumbs;
};

/**
 * Breadcrumbs for a results page: Home › Property › Duplex.
 *
 * The API's trail from `metaDetails.breadcrumbs` is used when it is a real
 * list of crumbs; otherwise the trail is built from the category tree.
 *
 * @param {object|null} category
 * @param {object|null} subcategory
 * @param {unknown} [apiBreadcrumbs]  `metaDetails.breadcrumbs` from `categoryServiceList`.
 * @returns {Array<{name: string, href?: string}>}
 */
export const listingBreadcrumbs = (category, subcategory, apiBreadcrumbs) => {
  const fromApi = toCrumbs(apiBreadcrumbs);
  if (fromApi.length > 1) return fromApi;

  const crumbs = [{ name: 'Home', href: '/' }];

  if (!category) return [...crumbs, { name: 'Search' }];

  if (subcategory) {
    crumbs.push({ name: category.name, href: categoryHref(category) });
    crumbs.push({ name: subcategory.name });
  } else {
    crumbs.push({ name: category.name });
  }

  return crumbs;
};

/**
 * Metadata for a results page.
 *
 * Title, description and keywords come from `categoryServiceList.metaDetails`
 * (admin panel). Any of them left blank — or the whole block, which the API
 * omits when a search has no results — is composed from the category name
 * instead: "Duplex for Rent in Nigeria".
 *
 * @param {object|null} category      `null` on a search with no category.
 * @param {object|null} [subcategory]
 * @param {{title?: string, keywords?: string, description?: string}} [apiMeta]
 */
export const listingMetadata = (category, subcategory = null, apiMeta = {}) => {
  if (!category) {
    return buildMetadata({
      meta: apiMeta,
      fallbackTitle: 'Search rentals',
      fallbackDescription: 'Search verified rental listings across Nigeria on Legally Rental.',
      canonical: '/search',
    });
  }

  const what = subcategory?.name || category.name;
  // Filters (city, dates, price, page) are left off, so every filtered view
  // points search engines at the one category page.
  const canonical = categoryHref(category, subcategory);

  const composedKeywords = [
    `${what} rental`,
    `${what} for rent`,
    `${what} rental Nigeria`,
    subcategory ? `${category.name} rental` : '',
    'Legally Rental',
  ]
    .filter(Boolean)
    .map((keyword) => keyword.toLowerCase().replace(/^legally rental$/, 'Legally Rental'))
    .join(', ');

  return buildMetadata({
    meta: {
      title: text(apiMeta?.title),
      description: text(apiMeta?.description),
      keywords: text(apiMeta?.keywords) || composedKeywords,
    },
    fallbackTitle: `${what} for Rent in Nigeria`,
    fallbackDescription: `Browse verified ${what.toLowerCase()} rentals across Nigeria on Legally Rental. Compare prices, check availability and book securely.`,
    canonical,
  });
};

/**
 * schema.org `BreadcrumbList`, so search results show the trail instead of the
 * bare URL.
 *
 * @param {Array<{name: string, href?: string}>} crumbs
 */
export const breadcrumbJsonLd = (crumbs) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((crumb, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: crumb.name,
    ...(crumb.href ? { item: new URL(crumb.href, SITE_URL).toString() } : {}),
  })),
});
