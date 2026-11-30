import { notFound } from 'next/navigation';
import Script from 'next/script';
import CheckoutFlow from '@/components/rental/CheckoutFlow';
import { getServiceDetails } from '@/actions/getServiceDetails';
import { readBookingSelection, toSearchParams } from '@/lib/bookingParams';

export const metadata = {
  title: 'Confirm and pay',
  // A half-finished booking is nobody's landing page.
  robots: { index: false, follow: false },
};

/**
 * `/rental/<slug>/checkout?from=&to=&guests=`
 *
 * The selection travels in the URL rather than in a store: it survives the
 * sign-in round trip the first step may force, it is shareable, and a refresh
 * mid-checkout keeps the dates the visitor picked. The listing itself is
 * re-fetched here rather than passed along, so the price shown at payment is the
 * live one and not whatever the details page held a few minutes ago.
 */
export default async function CheckoutPage({ params, searchParams }) {
  const { slug } = await params;
  const query = await searchParams;

  // A guest reaches this page and signs in at step 1, keeping their dates and
  // party on screen the whole way — bouncing them to `/login` first would show a
  // sign-in wall in place of the booking they are part-way through.
  const kmParam = String((Array.isArray(query?.km_type) ? query.km_type[0] : query?.km_type) ?? '');

  // Priced for the chosen km allowance, exactly as the listing page was.
  const { service } = await getServiceDetails(slug, { kmType: kmParam });

  if (!service) notFound();

  // Vehicles only: the plan in the URL when the listing offers it, else the first.
  const kmType =
    service.rentalType === 'VEHICLE'
      ? (service.kmTypes.find((option) => option.value === kmParam)?.value ??
        service.kmTypes[0]?.value ??
        '')
      : '';

  // Same keys the listing page writes into its own address bar, read through the
  // same helper, so Reserve cannot hand over a selection this page misreads.
  const { dates, party, hours } = readBookingSelection(toSearchParams(query));

  return (
    <>
      {/* Payment SDKs, loaded only where they are used. Both attach a global
          (`window.paypal`, `window.SeerbitPay`); `<PaypalButtons>` waits for
          its own, and the guest is still reviewing the booking while they load.
          Paystack needs no tag — it is bundled from `@paystack/inline-js`. */}
      <Script
        id="paypal-sdk"
        src={`https://www.paypal.com/sdk/js?client-id=${process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID}&currency=USD&components=buttons`}
        strategy="afterInteractive"
      />
      <Script
        id="seerbit-sdk"
        src="https://checkout.seerbitapi.com/api/v2/seerbit.js"
        strategy="afterInteractive"
      />
      <CheckoutFlow
        service={service}
        from={dates.from}
        to={dates.to}
        party={party}
        hours={hours}
        kmType={kmType}
      />
    </>
  );
}
