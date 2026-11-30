'use client';

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useToast } from '@/context/toastContext';
import {
  ChangeDatesModal,
  ChangeGuestsModal,
  ChangeKmPlanModal,
} from '@/components/rental/BookingEditModals';
import { clampHours } from '@/components/rental/BookingHoursPicker';
import { formatBookingLength, resolveBookingLength } from '@/lib/bookingLength';
import { PAYMENT_TYPE, payWithGateway, toPaypalUsd } from '@/lib/paymentGateways';
import PaypalButtons from '@/components/rental/PaypalButtons';
import CheckoutSummary from '@/components/rental/CheckoutSummary';
import { nightsBetween } from '@/components/rental/ServiceBookingCard';
import { toBookingParams } from '@/lib/bookingParams';
import { toDayjs } from '@/components/theme/DateField';
import { createOrder } from '@/actions/createOrder';
import { getCheckoutQuote } from '@/actions/getCheckoutQuote';
import { useAuth } from '@/context/authContext';
import { CURRENCY_SYMBOL, PAYPAL_FEE_PERCENT } from '@/lib/constants';

/**
 * The gateways `createOrder` accepts as `payment_type`.
 *
 * Kept as data so the radio list, the submitted value and the default can never
 * drift apart.
 */
const PAYMENT_METHODS = Object.freeze([
  {
    value: 'PAYSTACK',
    apiValue: PAYMENT_TYPE.PAYSTACK,
    label: 'Pay with Paystack',
    hint: 'Secure card payment via Paystack.',
  },
  {
    value: 'SEERBIT',
    apiValue: PAYMENT_TYPE.SEERBIT,
    label: 'Pay with Seerbit',
    hint: 'Card, transfer or USSD via Seerbit.',
  },
  {
    value: 'PAYPAL',
    apiValue: PAYMENT_TYPE.PAYPAL,
    label: 'Pay with PayPal',
    hint: 'Pay in USD with your PayPal account.',
    /**
     * Stated before the visitor commits, not discovered on PayPal's own screen —
     * and built from the percentage that is actually charged, so the sentence
     * cannot claim 1.5% while the arithmetic applies something else.
     */
    note: ({ percent, usd }) =>
      `A ${percent}% fee is charged by PayPal for processing.`,
    /** Settles in dollars, so the naira total is converted at the quote's rate. */
    currency: 'USD',
  },
]);

const toNumber = (value) => {
  const parsed = Number.parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * "21–23 Aug 2026", "28 Aug – 2 Sep 2026", or a single "22 Aug 2026".
 *
 * The one-day case is not cosmetic: an hourly booking sends the same date as both
 * ends, and "22–22 Aug 2026" reads as a typo.
 */
const formatDateSpan = (start, end) => {
  if (!start || !end) return '';
  if (start.isSame(end, 'day')) return start.format('D MMM YYYY');

  return start.isSame(end, 'month')
    ? `${start.format('D')}–${end.format('D MMM YYYY')}`
    : `${start.format('D MMM')} – ${end.format('D MMM YYYY')}`;
};

const money = (value) =>
  `${CURRENCY_SYMBOL}${value.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/**
 * Builds the price breakdown from the listing and the chosen dates.
 *
 * A fallback, not the authority: `checkoutOrder` prices a booking properly and is
 * what `getCheckoutQuote` calls, but it needs a session, so a signed-out visitor
 * gets this arithmetic instead. It leaves out everything only the server knows —
 * the discounts, the service fee and the VAT — hence the "estimated total" notice
 * that goes with it.
 *
 * The rate and the deposit, and nothing else. The listing's per-stay fees are
 * deliberately left out even though they are on hand: the server applies them
 * against the real booking, so listing them here quoted a bill this arithmetic
 * cannot actually produce — seven fee rows above a total the notice underneath
 * described as *excluding* fees. Two answers to "what will this cost", of which
 * only one is the price. The estimate now says the smaller, honest thing and lets
 * the quote fill in the rest.
 */
export const buildQuote = (service, from, to, hours = 0) => {
  const nights = nightsBetween(from, to);
  const rate = toNumber(service.amount);
  const refundable = toNumber(service.cautionAmount);

  // An hourly listing sells hours, so that — not the night count — is what the
  // rate multiplies. Both are shown as "rate × n unit" so the line reads the same.
  const units = service.isHourly ? hours : nights;
  const unit = service.isHourly ? 'hour' : 'night';

  const rentalLines = [];

  if (units > 0 && rate > 0) {
    rentalLines.push({
      key: 'rate',
      label: `${money(rate)} × ${units} ${unit}${units === 1 ? '' : 's'}`,
      amount: rate * units,
    });
  }

  if (refundable > 0) {
    rentalLines.push({
      key: 'deposit',
      label: 'Deposit Amount',
      amount: refundable,
      note: 'refundable',
    });
  }

  const sections = [{ key: 'rental', title: '', lines: rentalLines }].filter(
    (section) => section.lines.length > 0,
  );

  const start = toDayjs(from);
  const end = toDayjs(to);

  return {
    nights,
    hours: service.isHourly ? hours : 0,
    /** "1 week" / "7 nights" — the span said in the unit the listing is sold by. */
    lengthLabel: formatBookingLength({ nights, hours, length: resolveBookingLength(service) }),
    sections,
    refundable,
    total: sections.reduce(
      (sum, section) => sum + section.lines.reduce((acc, line) => acc + line.amount, 0),
      0,
    ),
    dateLabel: formatDateSpan(start, end),
  };
};

/**
 * "Confirm and Pay" — the three-step checkout.
 *
 * Steps are disclosure, not routing: everything lives on one page so the summary
 * stays visible and a half-finished booking cannot be deep-linked into. The
 * first step collapses to "done" for a signed-in visitor rather than being
 * skipped, so the numbering always matches the design.
 *
 * @param {object} props
 * @param {import('@/utils/mappers').ServiceDetailViewModel} props.service
 * @param {string} props.from  `YYYY-MM-DD`
 * @param {string} props.to
 * @param {{adults: number, children: number, infants: number, pets: number}} props.party
 * @param {number} [props.hours] Hourly listings; `0` when the URL carried none.
 * @param {string} [props.kmType] Vehicles: the km plan the listing was priced for.
 */
export default function CheckoutFlow({
  service,
  from: initialFrom,
  to: initialTo,
  party: initialParty,
  hours: initialHours = 0,
  kmType = '',
}) {
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated } = useAuth();

  /**
   * Editable here rather than only on the listing: the summary's Edit links open
   * dialogs, and a change has to re-price without a round trip to the listing
   * and back. Seeded from the URL, and written back to it on every change so a
   * refresh — or the sign-in detour — keeps the edit.
   */
  const [dates, setDates] = useState({ from: initialFrom, to: initialTo });
  const [party, setParty] = useState(initialParty);
  const [editing, setEditing] = useState(null);

  /**
   * Editable here, like the dates and the party.
   *
   * It used to be read straight off the URL and held constant, which made an
   * hourly booking the one thing the checkout could not change: the length *is*
   * the hour count, so a visitor who wanted three hours instead of one had to go
   * back to the listing. It now has its own row in the summary, with the stepper
   * in it rather than an Edit link — one number does not need a dialog.
   *
   * `0` for anything not priced by the hour, which is what keeps `hours` out of
   * the URL and off the order for every other listing.
   */
  const [hours, setHours] = useState(() => (service.isHourly ? clampHours(initialHours) : 0));

  /**
   * Vehicle km plan. Changing it reprices the listing itself (`service.amount`
   * comes from `buyerServiceDetails` for that `km_type`), so — unlike the
   * dates — it goes through the router to re-run the page. Optimistic so the
   * summary shows the new plan at once.
   */
  const hasKmTypes = service.rentalType === 'VEHICLE' && service.kmTypes?.length > 0;
  const [isRepricing, startRepricing] = useTransition();
  const [selectedKm, setSelectedKm] = useOptimistic(kmType);
  const selectedKmPlan = hasKmTypes
    ? (service.kmTypes.find((option) => option.value === selectedKm) ?? null)
    : null;

  /** The selection as URL params — dates, party, hours and the km plan. */
  const bookingQuery = (nextDates, nextParty, nextHours, nextKm = kmType) => {
    const params = toBookingParams({
      dates: nextDates,
      party: nextParty,
      takesGuests: Boolean(service.booking?.takesGuests),
      hours: service.isHourly ? clampHours(nextHours) : 0,
    });
    if (hasKmTypes && nextKm) params.set('km_type', nextKm);
    return params.toString();
  };

  /** The seller's length rules, resolved exactly as the listing card resolves them. */
  const length = useMemo(() => resolveBookingLength(service), [service]);

  const { from, to } = dates;

  const [paymentType, setPaymentType] = useState(PAYMENT_METHODS[0].value);
  const [useWallet, setUseWallet] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  /**
   * True only while a gateway popup (Paystack / Seerbit) is open and its answer
   * is awaited — not while the order is being recorded. Lets a change of method
   * unlock the page if a gateway never reports its close.
   */
  const gatewayPendingRef = useRef(false);
  const [fieldErrors, setFieldErrors] = useState({});

  /** The client-side estimate — what a signed-out visitor sees. */
  const estimate = useMemo(() => buildQuote(service, from, to, hours), [service, from, to, hours]);

  /**
   * The last quote the API returned, tagged with the booking it priced.
   *
   * "Loading" is derived from that tag rather than stored: a separate flag would
   * have to be raised synchronously inside the effect, which is the cascading
   * render React warns about. Comparing keys says the same thing for free.
   */
  const [pricing, setPricing] = useState({ quote: null, key: '', error: '' });

  const listingHref = `/rental/${service.slug}`;
  const hasDates = Boolean(from && to && estimate.nights > 0);

  /**
   * Re-priced whenever anything the total depends on changes — and on first
   * paint, which is what makes a refresh show live figures rather than the
   * estimate. Keyed on a string so a fresh `party` object each render does not
   * re-request an unchanged booking.
   */
  const pricingKey = `${service.id}|${from}|${to}|${party.adults}|${party.children}|${party.infants}|${party.pets}|${hours}|${useWallet}|${kmType}`;

  useEffect(() => {
    if (!isAuthenticated || !hasDates) return undefined;

    let cancelled = false;

    getCheckoutQuote({
      serviceId: service.id,
      from,
      to,
      party: service.booking?.takesGuests ? party : null,
      hours,
      kmType: hasKmTypes ? kmType : '',
      useWallet,
    }).then((result) => {
      if (cancelled) return;
      setPricing({
        quote: result.quote,
        key: pricingKey,
        // Only a real failure is worth showing; the estimate carries on regardless.
        error: result.status ? '' : result.message,
      });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pricingKey` stands in for the booking inputs; see above
  }, [pricingKey, isAuthenticated, hasDates]);

  const isPricing =
    (isAuthenticated && hasDates && pricing.key !== pricingKey) || isRepricing;

  /**
   * Applies an edit and mirrors it into the URL, without a navigation.
   *
   * Takes the hour count too, so the URL it writes matches the state it sets. An
   * edit that changed hours while the query kept the old number would survive a
   * refresh as the old booking — and the sign-in round trip reads that same query.
   */
  const applyEdit = (nextDates, nextParty, nextHours = hours) => {
    setDates(nextDates);
    setParty(nextParty);
    setHours(service.isHourly ? clampHours(nextHours) : 0);
    setEditing(null);

    const query = bookingQuery(nextDates, nextParty, nextHours);
    window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
  };

  /** Re-runs the page for the new plan; dates, party and hours ride along in the URL. */
  const applyKmPlan = (nextKm) => {
    setEditing(null);
    if (!nextKm || nextKm === kmType) return;

    const query = bookingQuery(dates, party, hours, nextKm);
    startRepricing(() => {
      setSelectedKm(nextKm);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  };

  const dateLabel = formatDateSpan(toDayjs(from), toDayjs(to));

  // The server's numbers win as soon as they arrive: it alone knows the fee
  // percentage, the VAT rate and how many nights of the range are weekend ones.
  /**
   * `lengthLabel` is carried over from the estimate rather than read off the API
   * response, which does not send one: the span is the visitor's own choice and
   * is the same either way, so the label must not blank out the moment the
   * server's figures arrive.
   */
  const quote = pricing.quote ? { ...pricing.quote, lengthLabel: estimate.lengthLabel } : estimate;
  const walletBalance = pricing.quote ? pricing.quote.walletBalance : toNumber(user?.wallet);

  const selectedMethod = PAYMENT_METHODS.find((method) => method.value === paymentType);

  /**
   * The naira total in dollars — not shown anywhere, but it is what PayPal has to
   * be *charged*, since it settles in USD while every figure here is in naira.
   *
   * `paypal_rate` is naira per dollar, so the total divides by it. Empty unless the
   * API actually sent a rate, which is what stops a guessed rate reaching a real
   * charge: with no rate there is no dollar amount, and PayPal cannot proceed.
   */
  /**
   * PayPal's processing percentage: the API's figure when it sends one, the
   * platform's own rate when it does not.
   *
   * The fallback is the fix for a real undercharge. `paypal_charges` is not always
   * in the response, `num()` reads its absence as `0`, and `toPaypalUsd` reads `0`
   * as "no fee" — so a ₦82,270.98 booking at ₦1,400/$ was charging $58.76 instead
   * of $59.64, with the payment step promising 1.5% the whole time. Absent and
   * "genuinely nothing" are indistinguishable here, so the safe reading of a
   * missing rate is the stated one, not free.
   */
  const paypalPercent = quote.paypalCharges > 0 ? quote.paypalCharges : PAYPAL_FEE_PERCENT;

  const paypalUsd =
    selectedMethod?.currency === 'USD'
      ? toPaypalUsd(quote.total, quote.paypalRate, paypalPercent)
      : 0;

  /**
   * The wallet covered the whole booking, so no gateway is involved and there is
   * no reference to collect. `walletApplied` is the server's figure for how much
   * of the total it absorbed.
   */
  const isWalletOnly = useWallet && quote.total <= 0 && (quote.walletApplied ?? 0) > 0;

  /** PayPal cannot be driven from the shared button; it renders its own. */
  const isPaypal = paymentType === 'PAYPAL';

  /**
   * The whole selection, for the sign-in round trip: step 1 sends the visitor to
   * `/login` and back, and the booking has to survive that intact.
   */
  const partyParams = bookingQuery({ from, to }, party, hours);

  /**
   * Records the booking against a charge that has **already succeeded**.
   *
   * Split from the charging step because the two are reached differently: Paystack
   * and Seerbit resolve back into `handleSubmit`, while PayPal reports from its own
   * buttons. Both land here so the order, the error handling and the redirect exist
   * once.
   */
  const recordOrder = async ({ txnNo, paymentResponse }) => {
    const result = await createOrder({
      serviceId: service.id,
      from,
      to,
      // Only stays send a party; the endpoint leaves the fields blank otherwise.
      party: service.booking?.takesGuests ? party : null,
      hours,
      kmType: hasKmTypes ? kmType : '',
      paymentType: selectedMethod?.apiValue ?? PAYMENT_TYPE.WALLET,
      txnNo,
      paymentResponse,
      useWallet,
    });

    if (!result.status) {
      setFieldErrors(result.fieldErrors);

      /**
       * The charge went through but the booking did not record. Never presented as
       * a plain failure: the visitor has paid, and the reference is the only thing
       * that lets support reconcile it.
       */
      toast.error(
        txnNo
          ? `${result.message} Your payment reference is ${txnNo} — please contact support before paying again.`
          : result.message,
      );
      return;
    }

    toast.success(result.message || 'Booking confirmed.');

    const orderNumber =
      result.order?.order_number ?? result.order?.orderNumber ?? result.order?.id ?? '';

    router.push(
      orderNumber
        ? `/booking-confirmed?order=${encodeURIComponent(orderNumber)}`
        : '/booking-confirmed',
    );
  };

  /** PayPal's buttons have already taken the money by the time this runs. */
  const handlePaypalPaid = async (charge) => {
    if (!charge.status) {
      if (charge.message) toast.error(charge.message);
      return;
    }

    setIsSubmitting(true);
    try {
      await recordOrder({ txnNo: charge.txnNo, paymentResponse: charge.details });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;

    setFieldErrors({});
    setIsSubmitting(true);

    /**
     * Money first, order second.
     *
     * The gateway charges in the browser and hands back its own reference, which
     * `checkoutOrder` then records the booking against — an order created without
     * one is an unpaid order, so this sequence is not interchangeable.
     */
    try {
      // A booking settled entirely from the wallet never reaches a gateway, so
      // there is no reference to collect.
      if (isWalletOnly) {
        await recordOrder({ txnNo: '', paymentResponse: null });
        return;
      }

      gatewayPendingRef.current = true;
      let charge;
      try {
        charge = await payWithGateway({
          gateway: paymentType,
          amount: quote.total,
          email: user?.email ?? '',
          // The profile endpoint returns snake_case; the camelCase spellings are a
          // fallback for the newer flat shape `getUserProfile` also accepts.
          name:
            [user?.first_name ?? user?.firstName, user?.last_name ?? user?.lastName]
              .filter(Boolean)
              .join(' ') ||
            (user?.name ?? ''),
          reference: `SB_${Date.now()}`,
        });
      } finally {
        gatewayPendingRef.current = false;
      }

      if (!charge.status) {
        // Cancelled at the gateway, or it refused the card. Nothing was created, so
        // the visitor can simply try again.
        if (charge.message) toast.error(charge.message);
        return;
      }

      // Even if the page was unlocked by a change of method meanwhile: money
      // was taken, so the booking must be recorded. Re-locked for that.
      setIsSubmitting(true);
      await recordOrder({ txnNo: charge.txnNo, paymentResponse: charge.details });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="checkout-sec">
      <div className="container">
        <div className="checkout-head">
          <Link className="checkout-back" href={listingHref} aria-label="Back to listing">
            <i className="icon icon-chevron-left" aria-hidden="true" />
          </Link>
          <h1 className="checkout-title">Confirm and Pay</h1>
        </div>

        {!hasDates ? (
          <div className="notice-bar">
            Pick your dates on the listing before continuing.{' '}
            <Link href={listingHref}>Choose dates</Link>
          </div>
        ) : null}

        <div className="row checkout-row">
          <div className="col-lg-7">
            {isAuthenticated ? (
              <div className="checkout-step-body">
                <p className="checkout-lead">
                  Proceed to payment
                  <small>You&apos;ll be directed to your gateway to complete payment.</small>
                </p>

                {walletBalance > 0 ? (
                  <div className="checkout-wallet-group">
                    <label className="checkout-wallet">
                      <input
                        type="checkbox"
                        checked={useWallet}
                        onChange={(event) => setUseWallet(event.target.checked)}
                      />
                      <span className="checkout-wallet-icon">
                        <i className="icon icon-wallet" aria-hidden="true"></i>
                      </span>
                      <span>
                        Use Wallet Balance
                        <small>
                          Available: <font>{money(walletBalance)}</font>
                        </small>
                      </span>
                    </label>
                  </div>
                ) : null}
                <div className="checkout-methods--group">
                  <h3 className="checkout-methods--group-title">Payment Method</h3>
                  <div className="checkout-methods">
                    {PAYMENT_METHODS.map((method) => (
                      <label
                        key={method.value}
                        className={`checkout-method ${
                          paymentType === method.value ? 'is-selected' : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name="payment-method"
                          value={method.value}
                          checked={paymentType === method.value}
                          onChange={() => {
                            setPaymentType(method.value);
                            /**
                             * The agreement is to *this* button: "By selecting the
                             * button, I agree" reads against whichever control is
                             * about to charge, so switching method withdraws the
                             * tick rather than carrying it across.
                             *
                             * It also re-gates PayPal — its buttons are live the
                             * moment they are un-dimmed, with no Confirm step in
                             * between to catch a stale agreement.
                             */
                            setAgreed(false);
                            // A rejection about the old method is not about the new one.
                            setFieldErrors({});
                            // A gateway popup that closed without saying so left the
                            // page "submitting" — PayPal's buttons stayed dimmed. The
                            // payer has moved on, so the lock goes. (Not while an
                            // order is being recorded: that is not gateway-pending.)
                            if (gatewayPendingRef.current) setIsSubmitting(false);
                          }}
                        />
                        <span>
                          {method.label}
                          <small>{method.hint}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                  {selectedMethod?.note ? (
                    <p className="checkout-method-note">
                      {selectedMethod.note({ percent: paypalPercent, usd: paypalUsd })}
                    </p>
                  ) : null}

                  {fieldErrors.payment_type ? (
                    <p className="checkout-error">{fieldErrors.payment_type}</p>
                  ) : null}
                </div>

                <div className="checkout-methods--footer">
                  <label className="checkout-terms">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(event) => setAgreed(event.target.checked)}
                    />
                    <span>By selecting the button, I agree to the booking terms.</span>
                  </label>

                  {/* Whatever the API rejected that this form has no field for
                        — dates, guests — still has to be readable. */}
                  {Object.entries(fieldErrors)
                    .filter(([field]) => field !== 'payment_type')
                    .map(([field, message]) => (
                      <p className="checkout-error" key={field}>
                        {message}
                      </p>
                    ))}

                  {/* PayPal's SDK only charges through buttons it draws itself, so
                      it replaces the shared one rather than sitting beside a
                      Confirm that could not drive it. The terms checkbox still
                      gates it — the buttons are drawn but inert until it is ticked,
                      and a method change clears the tick, so they re-gate too. */}
                  {isPaypal ? (
                    paypalUsd > 0 ? (
                      /* Shown but inert until the booking is payable and the terms
                         are ticked — dimmed and click-through-proof rather than
                         swapped for a message, so the control never moves under
                         the pointer as the form becomes valid. */
                      <div
                        className={`checkout-paypal-gate ${
                          !agreed || !hasDates || isSubmitting ? 'is-disabled' : ''
                        }`.trim()}
                        aria-disabled={!agreed || !hasDates || isSubmitting}
                      >
                        <PaypalButtons amountUsd={paypalUsd} onPaid={handlePaypalPaid} />
                      </div>
                    ) : (
                      <p className="checkout-method-note">
                        PayPal is unavailable for this booking — no exchange rate was returned.
                      </p>
                    )
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary w-100"
                      onClick={handleSubmit}
                      disabled={!agreed || !hasDates || isSubmitting}
                    >
                      {isSubmitting ? 'Confirming…' : 'Confirm and Pay'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="checkout-step-body">
                <ol className="checkout-steps">
                  <li className={`checkout-step ${isAuthenticated ? 'is-done' : 'is-active'}`}>
                    <div className="checkout-step-head">
                      <h2>1. Log in or sign up</h2>
                      <Link
                        className="btn btn-primary btn-sm"
                        href={`/login?redirect=${encodeURIComponent(
                          `${listingHref}/checkout?${partyParams}`,
                        )}`}
                      >
                        Continue
                      </Link>
                    </div>
                  </li>

                  <li className={`checkout-step ${isAuthenticated ? 'is-active' : 'is-locked'}`}>
                    <div className="checkout-step-head">
                      <h2>2. Add a payment method</h2>
                    </div>
                  </li>

                  <li className={`checkout-step ${isAuthenticated ? 'is-active' : 'is-locked'}`}>
                    <div className="checkout-step-head">
                      <h2>3. Review your reservation</h2>
                    </div>
                  </li>
                </ol>
              </div>
            )}
          </div>

          <div className="col-lg-5">
            <CheckoutSummary
              service={service}
              quote={quote}
              party={party}
              takesGuests={Boolean(service.booking?.takesGuests)}
              dateLabel={dateLabel}
              hours={hours}
              onEditDates={() => setEditing('dates')}
              // No dialog: the stepper applies straight away and re-prices, the
              // same path an edit dialog's Save takes.
              onHoursChange={(nextHours) => applyEdit(dates, party, nextHours)}
              onEditGuests={() => setEditing('guests')}
              kmPlan={selectedKmPlan}
              onEditKmPlan={() => setEditing('km')}
              isPricing={isPricing}
              isEstimate={!pricing.quote}
            />
          </div>
        </div>
      </div>

      <ChangeDatesModal
        open={editing === 'dates'}
        value={dates}
        onClose={() => setEditing(null)}
        onSave={(nextDates) => applyEdit(nextDates, party)}
        // The same resolved rules the listing card uses, so a weekly listing
        // stays weekly when the dates are changed here.
        length={length}
        unavailableDates={service.unavailableDates}
      />


      {hasKmTypes ? (
        <ChangeKmPlanModal
          open={editing === 'km'}
          value={selectedKm}
          options={service.kmTypes}
          onClose={() => setEditing(null)}
          onSave={applyKmPlan}
        />
      ) : null}

      <ChangeGuestsModal
        open={editing === 'guests'}
        value={party}
        onClose={() => setEditing(null)}
        onSave={(nextParty) => applyEdit(dates, nextParty)}
        maxGuests={service.booking?.maxGuests ?? 0}
        petsAllowed={Boolean(service.booking?.petsAllowed)}
        includedGuests={service.booking?.includedGuests ?? 0}
        extraGuestFee={service.booking?.extraGuestFee ?? 0}
      />
    </section>
  );
}
