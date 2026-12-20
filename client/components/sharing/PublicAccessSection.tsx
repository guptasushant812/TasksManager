'use client';
import { useState } from 'react';
import { Check, Copy, Globe, RefreshCw, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { showSuccessToast } from '@/lib/toast';
import {
  copyToClipboard,
  getDefaultCustomISTInput,
  istInputToUtcIso,
} from '@/lib/sharingUtils';
import {
  DurationUnit,
  PublicLinkConfig,
  RecipientAccessType,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import ShareStatusBadge from './ShareStatusBadge';
import ValidityPicker from './ValidityPicker';

interface PublicAccessSectionProps {
  publicLink: PublicLinkConfig | null;
  onPublicUpdated: (updated: PublicLinkConfig) => void;
  onRefreshAll: () => Promise<void>;
  onError: (msg: string) => void;
}

export default function PublicAccessSection({
  publicLink,
  onPublicUpdated,
  onRefreshAll,
  onError,
}: PublicAccessSectionProps) {
  const [busy, setBusy] = useState(false);
  const [copiedLifetime, setCopiedLifetime] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);

  const [tempMode, setTempMode] = useState<RecipientAccessType>('duration');
  const [tempDurationVal, setTempDurationVal] = useState(7);
  const [tempDurationUnit, setTempDurationUnit] = useState<DurationUnit>('days');
  const [tempCustomDate, setTempCustomDate] = useState(() => getDefaultCustomISTInput(24));
  const [tempStartMode, setTempStartMode] = useState<'now' | 'scheduled'>('now');
  const [tempCustomStart, setTempCustomStart] = useState(() => getDefaultCustomISTInput(1));
  const [creatingTemp, setCreatingTemp] = useState(false);
  const [createdTemp, setCreatedTemp] = useState<TemporaryShareLinkItem | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  const publicEnabled = Boolean(publicLink?.isEnabled && !publicLink?.revokedAt);

  const handleToggle = async () => {
    if (!publicLink || busy) return;
    setBusy(true);
    try {
      const updated = await apiFetch<PublicLinkConfig>('/api/sharing/public', {
        method: 'PUT',
        body: { isEnabled: !publicLink.isEnabled, mode: 'lifetime' },
      });
      onPublicUpdated(updated);
      if (!updated.isEnabled) setCreatedTemp(null);
      await onRefreshAll();
      showSuccessToast(updated.isEnabled ? 'Public access enabled' : 'Public access disabled');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update public access.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    try {
      const updated = await apiFetch<PublicLinkConfig>('/api/sharing/public/regenerate', {
        method: 'POST',
      });
      onPublicUpdated(updated);
      setConfirmRegen(false);
      await onRefreshAll();
      showSuccessToast('Lifetime public link regenerated');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to regenerate lifetime link.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTemp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicEnabled || creatingTemp) return;

    let customStartsAt: string | undefined;
    if (tempStartMode === 'scheduled') {
      const startIso = istInputToUtcIso(tempCustomStart);
      if (!startIso) {
        onError('Please select a valid scheduled start date and time in IST.');
        return;
      }
      customStartsAt = startIso;
    }

    let payload: Record<string, unknown>;
    if (tempMode === 'custom_date') {
      const utcIso = istInputToUtcIso(tempCustomDate);
      if (!utcIso || new Date(utcIso).getTime() <= Date.now()) {
        onError('Please select a future expiration date and time in IST.');
        return;
      }
      payload = { customExpiresAt: utcIso, customStartsAt };
    } else {
      payload = {
        durationUnit: tempDurationUnit,
        durationValue: Math.max(1, Math.floor(Number(tempDurationVal) || 1)),
        customStartsAt,
      };
    }

    setCreatingTemp(true);
    try {
      const created = await apiFetch<TemporaryShareLinkItem>('/api/sharing/temporary-links', {
        method: 'POST',
        body: payload,
      });
      setCreatedTemp(created);
      await onRefreshAll();
      showSuccessToast('Temporary link created');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create temporary link.');
    } finally {
      setCreatingTemp(false);
    }
  };

  return (
    <section
      aria-labelledby="public-access-heading"
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)',
        padding: 'clamp(16px, 2.5vw, 22px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Globe size={18} style={{ color: publicEnabled ? 'var(--accent)' : 'var(--text-muted)' }} />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2
                id="public-access-heading"
                style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}
              >
                Public Access
              </h2>
              <ShareStatusBadge status={publicEnabled ? 'active' : 'disabled'} />
            </div>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {publicEnabled
                ? 'Anyone with an active public link can view the read-only board.'
                : 'Public links are inactive. Private email recipients remain unaffected.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={publicEnabled}
          aria-label={publicEnabled ? 'Disable public access' : 'Enable public access'}
          disabled={busy}
          onClick={handleToggle}
          style={{
            position: 'relative',
            width: 48,
            height: 26,
            borderRadius: 999,
            border: '1px solid var(--border)',
            background: publicEnabled ? 'var(--accent)' : 'var(--bg-elevated)',
            cursor: busy ? 'not-allowed' : 'pointer',
            flexShrink: 0,
            transition: 'background 0.2s ease',
            opacity: busy ? 0.65 : 1,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: 2,
              left: publicEnabled ? 24 : 2,
              width: 20,
              height: 20,
              borderRadius: '50%',
              background: '#ffffff',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.25)',
              transition: 'left 0.2s ease',
            }}
          />
        </button>
      </div>

      {publicEnabled && publicLink && (
        <div
          className="share-card-enter"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
            gap: 14,
            alignItems: 'start',
          }}
        >
          <div
            style={{
              padding: 16,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="label" style={{ margin: 0 }}>
                Lifetime Public Link
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRegen(true)}
                className="btn btn-ghost"
                style={{ fontSize: 12, padding: '4px 10px', gap: 5 }}
              >
                <RefreshCw size={12} />
                Regenerate
              </button>
            </div>

            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Permanent link that stays active until regenerated or turned off.
            </p>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                readOnly
                aria-label="Lifetime public sharing URL"
                className="input"
                value={publicLink.shareUrl || ''}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                style={{ flex: '1 1 200px', fontFamily: 'monospace', fontSize: 12.5 }}
              />
              <button
                type="button"
                disabled={!publicLink.shareUrl || busy}
                onClick={async () => {
                  if (publicLink.shareUrl && (await copyToClipboard(publicLink.shareUrl))) {
                    setCopiedLifetime(true);
                    showSuccessToast('Public link copied to clipboard');
                    setTimeout(() => setCopiedLifetime(false), 2000);
                  }
                }}
                className="btn btn-primary"
                style={{ background: 'var(--accent)', color: '#000000', fontWeight: 800, gap: 6 }}
              >
                {copiedLifetime ? <Check size={14} /> : <Copy size={14} />}
                {copiedLifetime ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <form
            onSubmit={handleCreateTemp}
            style={{
              padding: 16,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="label" style={{ margin: 0 }}>
                Create Temporary Link
              </span>
              <button
                type="submit"
                disabled={creatingTemp}
                className="btn btn-primary"
                style={{
                  background: 'var(--accent)',
                  color: '#000000',
                  fontWeight: 800,
                  fontSize: 12,
                  padding: '5px 12px',
                }}
              >
                {creatingTemp ? 'Creating...' : 'Create Link'}
              </button>
            </div>

            <ValidityPicker
              mode={tempMode}
              onModeChange={(m) => setTempMode(m === 'custom_date' ? 'custom_date' : 'duration')}
              durationValue={tempDurationVal}
              onDurationValueChange={setTempDurationVal}
              durationUnit={tempDurationUnit}
              onDurationUnitChange={setTempDurationUnit}
              customDate={tempCustomDate}
              onCustomDateChange={setTempCustomDate}
              durationLabel="Relative Duration"
              startMode={tempStartMode}
              onStartModeChange={setTempStartMode}
              customStartDate={tempCustomStart}
              onCustomStartDateChange={setTempCustomStart}
            />

            {createdTemp?.shareUrl && (
              <div
                className="share-card-enter"
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--accent-subtle)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                    Expires {createdTemp.expiresAtIST}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreatedTemp(null)}
                    aria-label="Dismiss created link"
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                  >
                    <X size={14} />
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    readOnly
                    className="input"
                    value={createdTemp.shareUrl}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    style={{ flex: '1 1 180px', fontFamily: 'monospace', fontSize: 12 }}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (createdTemp.shareUrl && (await copyToClipboard(createdTemp.shareUrl))) {
                        setCopiedTemp(true);
                        setTimeout(() => setCopiedTemp(false), 2000);
                      }
                    }}
                    className="btn btn-ghost"
                    style={{ fontSize: 12, gap: 5 }}
                  >
                    {copiedTemp ? <Check size={13} /> : <Copy size={13} />}
                    {copiedTemp ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      <ShareConfirmDialog
        open={confirmRegen}
        title="Regenerate Lifetime Public Link?"
        description="The current lifetime URL will stop working immediately and all active visitors using it will be signed out."
        confirmLabel="Regenerate Link"
        variant="amber"
        loading={busy}
        onConfirm={handleRegenerate}
        onCancel={() => !busy && setConfirmRegen(false)}
      />
    </section>
  );
}
