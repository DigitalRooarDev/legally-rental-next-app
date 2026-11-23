import Home from "@/components/home";
import { getBuyerDashboard } from "@/actions/getBuyerDashboard";
import { buildMetadata } from "@/lib/seo";

/**
 * Title, keywords and description come from `buyerDashboard.metaDetails`, so
 * they are edited in the admin panel. The fallbacks only show if it is blank.
 *
 * Same `cache()`d call as the page body — no extra request.
 */
export async function generateMetadata() {
  const { data } = await getBuyerDashboard();

  return buildMetadata({
    meta: data.meta,
    fallbackTitle: "Rent property, vehicles, equipment & fashion in Nigeria",
    canonical: "/",
  });
}

export default async function HomePage() {
  // Deduped with the root layout's call by `cache()` — one API request per render.
  const { data, error } = await getBuyerDashboard();

  return <Home data={data} error={error} />;
}
