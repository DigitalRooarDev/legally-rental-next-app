import { getCategories } from '@/actions/getCategories';
import { getSitemapListings } from '@/actions/getSitemapListings';
import { SITE_URL, absoluteUrl, categoryHref } from '@/lib/seo';

/**
 * `/sitemap.xml` — the home page, each category and sub-category page, and
 * every published listing at its canonical `/rental/<slug>` address.
 *
 * Built on request rather than at deploy time: the full listing crawl takes
 * about a minute against a cold API, which would stall every build. The API
 * pages behind it are cached for an hour (`getSitemapListings`), so the
 * sitemap follows listings being added or removed within that window.
 *
 * Filtered and paginated search URLs are deliberately absent — they are
 * `noindex` and canonicalise to the category page.
 */
export const dynamic = 'force-dynamic';

// Next.js writes `<loc>` values verbatim; a bare `&` in a sub-category URL
// would make the whole document invalid XML.
const xmlSafe = (url) => url.replace(/&/g, '&amp;');

const entry = (path, extra = {}) => ({ url: xmlSafe(absoluteUrl(path)), ...extra });

export default async function sitemap() {
  const [categories, listings] = await Promise.all([getCategories(), getSitemapListings()]);

  const pages = [
    entry('/', { changeFrequency: 'daily', priority: 1 }),
    entry('/about-us', { changeFrequency: 'yearly', priority: 0.3 }),
    entry('/cancellation-policy', { changeFrequency: 'yearly', priority: 0.3 }),
  ];

  const categoryPages = categories.flatMap((category) => [
    entry(categoryHref(category), { changeFrequency: 'daily', priority: 0.8 }),
    ...category.subcategories.map((subcategory) =>
      entry(categoryHref(category, subcategory), { changeFrequency: 'daily', priority: 0.7 }),
    ),
  ]);

  const listingPages = listings.map((listing) =>
    entry(`/rental/${encodeURIComponent(listing.slug)}`, {
      changeFrequency: 'weekly',
      priority: 0.6,
      ...(listing.image ? { images: [xmlSafe(new URL(listing.image, SITE_URL).toString())] } : {}),
    }),
  );

  return [...pages, ...categoryPages, ...listingPages];
}
