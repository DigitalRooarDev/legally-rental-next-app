import Image from 'next/image';
import ServiceActions from '@/components/rental/ServiceActions';
import ServiceBookingCard from '@/components/rental/ServiceBookingCard';
import ServiceGallery from '@/components/rental/ServiceGallery';
import ServicePolicyCard from '@/components/rental/ServicePolicyCard';
import ServiceReviews from '@/components/rental/ServiceReviews';
import ReviewsScrollLink from '@/components/rental/ReviewsScrollLink';
import { CURRENCY_SYMBOL } from '@/lib/constants';
import Breadcrumbs from '@/components/theme/Breadcrumbs';
import { SITE_URL } from '@/lib/seo';
import { formatPeriod, formatPrice, formatRating, stripHtml } from '@/utils/formats';

/**
 * Details page body.
 *
 * @param {object} props
 * @param {import('@/utils/mappers').ServiceDetailViewModel} props.service
 * @param {import('@/utils/mappers').BuyerReview[]} [props.reviews]  Page one, fetched
 *   server-side; `[]` when the listing has none or the call failed.
 * @param {{currentPage: number, lastPage: number, perPage: number, total: number}} [props.reviewPagination]
 */
export default function ServiceDetails({
  service,
  reviews = [],
  reviewPagination,
  breadcrumbs = [],
  kmType = '',
}) {
  const rating = formatRating(service.rating);
  const sellerRating = formatRating(service.seller?.rating);

  // The API stores descriptions as HTML; render as text rather than trusting it.
  const description = stripHtml(service.description).trim();

  const period = service.periodType ? formatPeriod(service.periodType) : '';

  // Only linked when there is a section to land on: a listing whose rating count
  // and review list disagree would otherwise offer a jump to nothing.
  const hasReviews = reviews.length > 0;

  const priceCards = [
    // Base and weekend prices are not shown for vehicles: the booking card already
    // shows the rate.
    ...(service.rentalType === 'VEHICLE'
      ? []
      : [
          { key: 'base', label: 'Base Price', icon: 'icon-payment-n', amount: service.basePrice, period },
          {
            key: 'weekend',
            label: 'Weekend Price',
            icon: 'icon-payment-n',
            amount: service.weekendPrice,
            period,
          },
        ]),
    {
      key: 'deposit',
      label: 'Refundable Security Deposit',
      icon: 'icon-refund-2',
      amount: service.cautionAmount,
      period: '',
    },
    // Last, and vehicles only. Hidden like the others when the API sends "" or 0.
    ...(service.rentalType === 'VEHICLE'
      ? [
          {
            key: 'additional-km',
            label: 'Additional KM Charge',
            icon: 'icon-payment-n',
            amount: service.additionalKmPrice,
            period: '/per km',
          },
        ]
      : []),
  ]
    .map((card) => ({ ...card, money: formatPrice(card.amount) }))
    .filter((card) => Number.parseFloat(card.money.base) > 0);

  return (
    <section className="service-details-sec">
      <div className="container">
        <Breadcrumbs items={breadcrumbs} />
        <div className="service-details-head">
          <h1 className="service-details-title">{service.name}</h1>

          <ServiceActions
            serviceId={service.id}
            name={service.name}
            isFavorite={service.isFavorite}
            shareUrl={`${SITE_URL}/rental/${service.slug}`}
          />

          {/* {service.categoryName ? (
              <span className="service-details-badge">{service.categoryName}</span>
            ) : null} */}
        </div>
        <ServiceGallery images={service.images} name={service.name} />

        <div className="row service-details-row">
          <div className="col-lg-7">
            {service.location || service.highlights?.length || rating ? (
              <div className="service-block">
                {service.location ? (
                  <h2 className="service-block-title"> {service.location}</h2>
                ) : null}
                {service.highlights?.length ? (
                  <ul className="product-card-specs">
                    {service.highlights.map((spec) => (
                      <li key={spec.label}>
                        {spec.icon ? (
                          <i className={`icon ${spec.icon}`} aria-hidden="true" />
                        ) : null}
                        {spec.label}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {rating ? (
                  <span className="service-details-rating">
                    <i className="icon icon-star" aria-hidden="true" /> {rating}
                    {service.ratingCount > 0 ? (
                      <>
                        {' · '}
                        {hasReviews ? (
                          <ReviewsScrollLink count={service.ratingCount} />
                        ) : (
                          <>
                            {service.ratingCount} Review{service.ratingCount === 1 ? '' : 's'}
                          </>
                        )}
                      </>
                    ) : null}
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="service-block">
              <>
                {priceCards.length > 0 ? (
                  <div>
                    <h2 className="service-block-title">
                      Price Breakup
                      {/* Vehicles only: the seller's note on the price, e.g.
                          "(Fuel Not Included)". */}
                      {service.rentalType === 'VEHICLE' && service.rentalNotes ? (
                        <small className="price-breakup-note"> ({service.rentalNotes})</small>
                      ) : null}
                    </h2>
                    <ul className="price-breakup">
                      {priceCards.map((card) => (
                        <li className="price-card" key={card.key}>
                          <span className="price-card-icon">
                            <i className={`icon ${card.icon}`} aria-hidden="true" />
                          </span>
                          <span className="price-card-body">
                            <span className="price-card-label">{card.label}</span>
                            <span className="price-card-amount">
                              {CURRENCY_SYMBOL}
                              {card.money.formatted}
                              {card.period ? <small>{card.period}</small> : null}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {service.seller ? (
                  <div className="service-seller">
                    {service.seller.image ? (
                      <Image
                        className="service-seller-avatar"
                        src={service.seller.image}
                        alt=""
                        width={48}
                        height={48}
                      />
                    ) : null}
                    <div>
                      <div className="service-seller-name">
                        {service.rentalType === 'VEHICLE' ? 'Ride with' : 'Stay with'}{' '}
                        {service.seller.name || 'Legally host'}
                      </div>
                      <div className="service-seller-rating">
                        {sellerRating ? (
                          <>
                            <i className="icon icon-star" aria-hidden="true" /> {sellerRating}
                            {service.seller.ratingCount > 0 ? (
                              <span> ({service.seller.ratingCount})</span>
                            ) : null}
                          </>
                        ) : (
                          <span>New host</span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </>
            </div>

            {description ? (
              <div className="service-block">
                <h2 className="service-block-title">Description</h2>
                <div className="cms-con">
                  <p>{description}</p>
                </div>
              </div>
            ) : null}

            {service.attributes.length > 0 ? (
              <div className="service-block">
                <h2 className="service-block-title">Details</h2>
                <dl className="service-attributes">
                  {service.attributes.map((attribute) => (
                    <div className="service-attribute" key={attribute.key}>
                      <span className="service-attr-icon">
                        <i className={`icon ${attribute.icon}`} aria-hidden="true" />
                      </span>
                      <div>
                        <dt>{attribute.label}</dt>
                        <dd>{attribute.value}</dd>
                      </div>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}

            {service.features.length > 0 ? (
              <div className="service-block">
                <h2 className="service-block-title">What this place offers</h2>
                <ul className="service-features">
                  {service.features.map((feature, index) => (
                    <li key={`${feature.id || feature.name}-${index}`}>
                      {feature.imageURL ? (
                        <Image src={feature.imageURL} alt="" width={24} height={24} />
                      ) : null}
                      {feature.name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {service.faqs.length > 0 ? (
              <div className="service-block">
                <h2 className="service-block-title">FAQs</h2>
                <dl className="service-faqs">
                  {service.faqs.map((faq, index) => (
                    <div key={index}>
                      <dt>{faq.question}</dt>
                      <dd>{stripHtml(faq.answer)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </div>

          <div className="col-lg-5">
            <div className="service-booking-column">
              <ServiceBookingCard service={service} kmType={kmType} />
              <ServicePolicyCard service={service} />
            </div>
          </div>
        </div>

        {hasReviews ? (
          <ServiceReviews
            serviceId={service.id}
            initialReviews={reviews}
            initialPagination={reviewPagination}
          />
        ) : null}
      </div>
    </section>
  );
}
