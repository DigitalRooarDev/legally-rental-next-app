import { SITE_URL } from '@/lib/seo';

/**
 * `/robots.txt` — everything public is crawlable; account, sign-in and booking
 * flow pages are not, since they are either private or a dead end for a
 * visitor arriving from search.
 */
export default function robots() {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/my-account',
        '/login',
        '/signup',
        '/forgot-password',
        '/reset-password',
        '/verify-otp',
        '/social-login',
        '/booking-confirmed',
        '/rental/*/checkout',
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
