'use client';

import { useState } from 'react';
import { useToast } from '@/context/toastContext';
import useWishlistToggle from '@/hooks/useWishlistToggle';
import { Button, Popover } from 'antd';

/**
 * Share and Save, top-right of the details head.
 *
 * Save reuses the cards' `useWishlistToggle`, so the heart, the guest queue and
 * the sign-in redirect behave exactly as they do in a grid — one listing cannot
 * be wishlisted two different ways.
 *
 * @param {object} props
 * @param {string|number} props.serviceId
 * @param {string} props.name
 * @param {boolean} [props.isFavorite=false]
 * @param {string} props.shareUrl  Absolute listing URL, from the server.
 */
export default function ServiceActions({ serviceId, name, isFavorite = false, shareUrl }) {
  /**
   * The social links are built while rendering, which also happens on the
   * server — where `window` does not exist. Reading `window.location.href`
   * there threw, and the whole listing page fell back to client-only rendering
   * (an empty page to search engines). The server passes the canonical URL in.
   */
  const encodedShareUrl = encodeURIComponent(shareUrl);

  const toast = useToast();
  const [saved, setSaved] = useState(Boolean(isFavorite));
  const [isPending, setIsPending] = useState(false);
  const toggle = useWishlistToggle();

  const handleSave = async () => {
    if (isPending) return;

    const next = !saved;
    setSaved(next);
    setIsPending(true);

    try {
      await toggle({ id: serviceId }, next);
    } catch {
      // Rejects on failure *and* on the sign-in redirect, so the heart must not
      // stay filled on a page we are leaving.
      setSaved(!next);
    } finally {
      setIsPending(false);
    }
  };

  const handleShare = async () => {
    // `window.location.href` rather than a composed URL: it is already canonical
    // here, and shares the exact page the visitor is looking at.
    const url = window.location.href;

    // The share sheet is the native path on mobile; the clipboard is the desktop
    // fallback. Both can be blocked, hence the message of last resort.
    if (navigator.share) {
      try {
        await navigator.share({ title: name, url });
        return;
      } catch (error) {
        // Dismissing the sheet rejects too — that is a choice, not a failure.
        if (error?.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied to clipboard.');
    } catch {
      toast.info(url);
    }
  };
  const handleCopyLink = async () => {
    const link = window.location.href;

    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied to clipboard.');
    } catch (error) {
      const textarea = document.createElement('textarea');
      textarea.value = link;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);

      toast.success('Link copied to clipboard.');
    }
  };
  const content = (
    <div>
      <ul className="social-share">
        <li>
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodedShareUrl}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <i className="icon icon-facebook"></i> Facebook
          </a>
        </li>
        <li>
          <a
            href={`https://twitter.com/intent/tweet?url=${encodedShareUrl}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <i className="icon icon-twitter"></i> Twitter
          </a>
        </li>
        <li>
          <a
            href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedShareUrl}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <i className="icon icon-linkedin"></i> Linkedin
          </a>
        </li>
        <li>
          <button className="dropdown-item" onClick={handleCopyLink}>
            <i className="icon icon-link"></i> Copy Link
          </button>
        </li>
      </ul>
    </div>
  );

  return (
    <div className="service-details-actions">
      <Popover placement="bottomRight" content={content} trigger="click">
        <button type="button" className="service-action">
          <i className="icon icon-share" aria-hidden="true" />
          <span>Share</span>
        </button>
      </Popover>

      <button
        type="button"
        className={`service-action ${saved ? 'is-saved' : ''}`}
        onClick={handleSave}
        disabled={isPending}
        aria-pressed={saved}
        aria-label={saved ? `Remove ${name} from wishlist` : `Save ${name} to wishlist`}
      >
        <i
          className={`icon ${saved ? 'icon-wishlist-fill' : 'icon-wishlist'}`}
          aria-hidden="true"
        />
        <span>{saved ? 'Saved' : 'Save'}</span>
      </button>
    </div>
  );
}
