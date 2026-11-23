import Link from 'next/link';
import { breadcrumbJsonLd } from '@/lib/seo';

/**
 * Visible breadcrumb trail plus its schema.org `BreadcrumbList`, so Google can
 * show "Home › Property › Duplex" in results instead of the raw URL.
 *
 * The last crumb is the current page: plain text with `aria-current`, never a
 * link to itself.
 *
 * @param {object} props
 * @param {Array<{name: string, href?: string}>} props.items
 * @param {string} [props.className]
 */
export default function Breadcrumbs({ items = [], className = '' }) {
  if (items.length < 2) return null;

  // `<` escaped so a listing name can never close the script tag early.
  const jsonLd = JSON.stringify(breadcrumbJsonLd(items)).replace(/</g, '\\u003c');

  return (
    <>
      <nav className={`site-breadcrumbs ${className}`.trim()} aria-label="Breadcrumb">
        <ol>
          {items.map((item, index) => {
            const isLast = index === items.length - 1;

            return (
              <li key={`${index}-${item.name}`}>
                {!isLast && item.href ? (
                  <Link href={item.href}>{item.name}</Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined}>{item.name}</span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
    </>
  );
}
