import { Spin } from 'antd';

/**
 * Shown while a page streams in.
 *
 * Takes a full screen of height on purpose: with a short spinner the footer
 * was drawn mid-screen and then shoved down when the page arrived — a layout
 * shift of ~0.44, nearly the whole CLS score. Pushed below the fold, the
 * footer's later move is out of view and does not count.
 */
export default function Loading() {
  return (
    <main className="container page-loading">
      <div className="empty-state text-center" role="status" aria-live="polite">
        <Spin />
      </div>
    </main>
  );
}
