import { notFound } from 'next/navigation';
import ActiveCategoryPublisher from '@/components/rental/ActiveCategoryPublisher';
import ServiceDetails from '@/components/rental/ServiceDetails';
import { getServiceDetails } from '@/actions/getServiceDetails';
import { getServiceReviews } from '@/actions/getServiceReviews';
import { formatPrice, stripHtml } from '@/utils/formats';
import { CURRENCY_SYMBOL } from '@/lib/constants';
import { getCategories } from '@/actions/getCategories';
import { buildMetadata, listingJsonLd, listingTitle, serviceBreadcrumbs } from '@/lib/seo';
import JsonLd from '@/components/theme/JsonLd';

/** `?km_type=` — a vehicle's km allowance, which reprices the listing. */
const readKmType = async (searchParams) => {
  const value = (await searchParams)?.km_type;
  return String((Array.isArray(value) ? value[0] : value) ?? '');
};

/**
 * `getServiceDetails` is `cache()`d, so this and the page body below share a
 * single API request rather than fetching the listing twice — as long as both
 * pass the same `kmType`.
 */
export async function generateMetadata({ params, searchParams }) {
  const { slug } = await params;
  const { service } = await getServiceDetails(slug, { kmType: await readKmType(searchParams) });
  
  if (!service) return { title: 'Listing not found', robots: { index: false } };

  // Title is always "<name> for Rent in <city> | Legally Rental" — unique per
  // listing and free of the price `meta_title` embeds. `meta_desc` and
  // `meta_keywords` from the seller portal are still used when present.
  return buildMetadata({
    meta: { ...service.meta, title: '' },
    fallbackTitle: listingTitle(service),
    fallbackDescription: listingDescription(service),
    canonical: `/rental/${service.slug || slug}`,
    images: service.images.slice(0, 1),
  });
}

/** Plain-text description: the listing's own copy, else a sentence built from it. */
const listingDescription = (service) => {
  const own = stripHtml(service.description).replace(/\s+/g, ' ').trim();
  if (own) return own.length > 160 ? `${own.slice(0, 157).trimEnd()}…` : own;

  const price = formatPrice(service.amount);
  return `Rent ${service.name}${service.location ? ` in ${service.location}` : ''} from ${CURRENCY_SYMBOL} ${price.formatted}${service.periodType ? ` ${service.periodType.toLowerCase()}` : ''}. Book securely on Legally Rental.`;
};

export default async function RentalDetailsPage({ params, searchParams }) {
  const { slug } = await params;
  const kmType = await readKmType(searchParams);
  // Public: a guest sees the whole listing. The sign-in is asked for at
  // checkout, where it is actually needed, rather than at the front door.
  const { service } = await getServiceDetails(slug, { kmType });

  if (!service) notFound();

  // The allowance on screen: the one in the URL when the listing offers it,
  // otherwise the first — which is also what the API prices without one.
  const selectedKmType =
    service.kmTypes.find((option) => option.value === kmType)?.value ??
    service.kmTypes[0]?.value ??
    '';

  // After the listing, not alongside it: `reviewDetailsList` keys off the
  // numeric id, which only the listing response carries — the URL holds the
  // slug. A failure returns an empty page rather than throwing.
  const [{ reviews, pagination }, categories] = await Promise.all([
    getServiceReviews({ serviceId: service.id }),
    // `cache()`d — the layout already loaded it. Names the sub-category crumb.
    getCategories(),
  ]);

  const breadcrumbs = serviceBreadcrumbs(service, categories);

  return (
    <>
      <JsonLd
        data={listingJsonLd({ ...service, slug: service.slug || slug }, listingDescription(service))}
      />
      {/* The id when the slug is absent — this endpoint sends only the former,
          and `findCategory` resolves either. */}
      <ActiveCategoryPublisher
        categorySlug={service.categorySlug || service.categoryId}
        rentalType={service.rentalType}
      />
      <ServiceDetails
        service={service}
        reviews={reviews}
        reviewPagination={pagination}
        breadcrumbs={breadcrumbs}
        kmType={selectedKmType}
      />
    </>
  );
}
