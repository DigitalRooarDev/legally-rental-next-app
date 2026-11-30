import { unstable_cache } from "next/cache";
import { fetchAPI } from "@/lib/api";
import { getCategories } from "@/actions/getCategories";
import { SERVICE_TYPES } from "@/lib/constants";

/**
 * Every listing the public can see, for `/sitemap.xml`.
 *
 * `categoryServiceList` returns only published, active listings, so whatever a
 * seller adds or takes down appears in or drops out of the sitemap on the next
 * refresh.
 *
 * Fetched **one request per category**, never page by page. The endpoint's
 * paging order is unstable: walking all pages of the unfiltered list returns
 * 3,020 rows but only ~1,960 distinct listings — the same listings repeat on
 * several pages and about a thousand never appear. A whole category in a single
 * page has no such gaps (verified: 3,020 rows, 3,020 distinct).
 *
 * The largest category takes ~50 s (the API spends ~25 ms per row), so the
 * slim result — slug and image only, a few hundred KB — is cached for an hour.
 * The raw responses (up to ~5 MB) are not: Next.js refuses to cache any fetch
 * over 2 MB. After the first build of the cache, a stale copy is served while
 * a fresh one is fetched in the background, so crawlers never wait on the API.
 */

const REVALIDATE_SECONDS = 3600;
// Far above any category today (largest: ~1,300) — one page must hold it all.
const PER_PAGE = 5000;
const TIMEOUT_MS = 120_000;

const loadCategory = (categoryId) =>
  fetchAPI("categoryServiceList", {
    method: "POST",
    body: {
      type: SERVICE_TYPES.RENTAL,
      user_id: "",
      newApp: true,
      page: "1",
      per_page: String(PER_PAGE),
      category_id: String(categoryId),
    },
    timeoutMs: TIMEOUT_MS,
  });

/** Only what the sitemap needs from each row. */
const toEntry = (service) => ({
  slug: typeof service?.slug === "string" ? service.slug.trim() : "",
  image: service?.serviceAttribute?.serviceImageURL || "",
});

const loadAllListings = async () => {
  const categories = await getCategories();
  const results = await Promise.all(categories.map((category) => loadCategory(category.id)));

  const failed = results.filter((result) => !result?.status).length;

  // Keyed by slug: no slug, no canonical `/rental/<slug>` address to list.
  const bySlug = new Map();
  results
    .flatMap((result) => (result?.status ? result.response?.serviceList ?? [] : []))
    .map(toEntry)
    .filter((entry) => entry.slug)
    .forEach((entry) => {
      if (!bySlug.has(entry.slug)) bySlug.set(entry.slug, entry);
    });

  const listings = Array.from(bySlug.values());

  // Throwing keeps a partial list out of the cache: on a background refresh
  // the previous complete copy stays in place.
  if (failed) {
    const error = new Error(`Sitemap: ${failed} category request(s) failed.`);
    error.listings = listings;
    throw error;
  }

  return listings;
};

const cachedListings = unstable_cache(loadAllListings, ["sitemap-listings-v1"], {
  revalidate: REVALIDATE_SECONDS,
  tags: ["sitemap"],
});

/** @returns {Promise<Array<{slug: string, image: string}>>} */
export async function getSitemapListings() {
  try {
    return await cachedListings();
  } catch (error) {
    // Nothing cached yet and a category failed: serve what did load rather
    // than an error page; the next request tries again.
    console.error(error?.message);
    return Array.isArray(error?.listings) ? error.listings : [];
  }
}
