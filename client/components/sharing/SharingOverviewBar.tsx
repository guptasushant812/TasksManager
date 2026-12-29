'use client';

export default function SharingOverviewBar() {
  return (
    <section aria-labelledby="share-overview-heading" className="share-overview-bar">
      <div className="share-overview-copy">
        <h1 id="share-overview-heading" className="share-overview-title">
          Share &amp; Access
        </h1>
        <p className="share-overview-subtitle">
          Control who can view your read-only task board, monitor active sessions, and manage security.
        </p>
      </div>
    </section>
  );
}
