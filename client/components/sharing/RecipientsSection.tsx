'use client';
import { useState } from 'react';
import { Check, Copy, Eye, KeyRound, Mail, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  copyToClipboard,
  getDefaultCustomISTInput,
  istInputToUtcIso,
} from '@/lib/sharingUtils';
import {
  DurationUnit,
  EmailDeliveryResult,
  RecipientAccessType,
  RecipientItem,
} from '@/types/sharing';
import ShareStatusBadge from './ShareStatusBadge';
import ValidityPicker from './ValidityPicker';

interface RecipientsSectionProps {
  recipients: RecipientItem[];
  showAddForm: boolean;
  onCloseAddForm: () => void;
  onRefreshAll: () => Promise<void>;
  onOpenDetails: (recipient: RecipientItem) => void;
  onRequestRevoke: (recipient: RecipientItem) => void;
  onError: (msg: string, existingRecipient?: RecipientItem | null) => void;
}

export default function RecipientsSection({
  recipients,
  showAddForm,
  onCloseAddForm,
  onRefreshAll,
  onOpenDetails,
  onRequestRevoke,
  onError,
}: RecipientsSectionProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pinMode, setPinMode] = useState<'random' | 'custom'>('random');
  const [customPin, setCustomPin] = useState('');
  const [accessType, setAccessType] = useState<RecipientAccessType>('duration');
  const [durationVal, setDurationVal] = useState(7);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('days');
  const [customDate, setCustomDate] = useState(() => getDefaultCustomISTInput(24 * 7));
  const [startMode, setStartMode] = useState<'now' | 'scheduled'>('now');
  const [customStartDate, setCustomStartDate] = useState(() => getDefaultCustomISTInput(1));
  const [submitting, setSubmitting] = useState(false);

  const [createdPin, setCreatedPin] = useState<{
    name: string;
    email: string;
    pin: string;
    emailDelivery?: EmailDeliveryResult;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);
  const [copiedRecipientId, setCopiedRecipientId] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) {
      onError('Recipient name is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onError('Please enter a valid recipient email address.');
      return;
    }
    if (pinMode === 'custom' && !/^\d{4}$/.test(customPin.trim())) {
      onError('Custom Access PIN must be exactly 4 numeric digits.');
      return;
    }

    let customExpiresAt: string | undefined;
    if (accessType === 'custom_date') {
      const utcIso = istInputToUtcIso(customDate);
      if (!utcIso || new Date(utcIso).getTime() <= Date.now()) {
        onError('Please select a future custom expiration date and time in IST.');
        return;
      }
      customExpiresAt = utcIso;
    }

    let customStartsAt: string | undefined;
    if (startMode === 'scheduled') {
      const startIso = istInputToUtcIso(customStartDate);
      if (!startIso) {
        onError('Please enter a valid scheduled start date and time in IST.');
        return;
      }
      customStartsAt = startIso;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch<RecipientItem>('/api/sharing/recipients', {
        method: 'POST',
        body: {
          name: cleanName,
          email: cleanEmail,
          customPin: pinMode === 'custom' ? customPin.trim() : undefined,
          accessType,
          durationUnit: accessType === 'duration' ? durationUnit : undefined,
          durationValue:
            accessType === 'duration'
              ? Math.max(1, Math.floor(Number(durationVal) || 1))
              : undefined,
          customStartsAt,
          customExpiresAt,
        },
      });

      if (created.generatedPin) {
        setCreatedPin({
          name: created.name,
          email: created.email,
          pin: created.generatedPin,
          emailDelivery: created.emailDelivery,
        });
      }

      setName('');
      setEmail('');
      setCustomPin('');
      setPinMode('random');
      onCloseAddForm();
      await onRefreshAll();
    } catch (err) {
      const match = recipients.find((r) => r.email.toLowerCase() === cleanEmail) || null;
      onError(err instanceof Error ? err.message : 'Failed to create recipient access.', match);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {createdPin && (
        <div
          className="share-card-enter"
          style={{
            padding: 14,
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-subtle)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--accent)' }}>
              Access PIN Ready for {createdPin.name}
            </span>
            <button
              type="button"
              onClick={() => setCreatedPin(null)}
              aria-label="Dismiss PIN notice"
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
            >
              <X size={15} />
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                fontFamily: 'monospace',
                fontSize: 19,
                fontWeight: 800,
                letterSpacing: '0.28em',
                color: 'var(--text-primary)',
              }}
            >
              {createdPin.pin}
            </span>
            <button
              type="button"
              onClick={async () => {
                if (await copyToClipboard(createdPin.pin)) {
                  setCopiedPin(true);
                  setTimeout(() => setCopiedPin(false), 2000);
                }
              }}
              className="btn btn-ghost"
              style={{ fontSize: 12, gap: 5 }}
            >
              {copiedPin ? <Check size={13} /> : <Copy size={13} />}
              {copiedPin ? 'Copied PIN' : 'Copy PIN'}
            </button>
          </div>
          {createdPin.emailDelivery && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
              {createdPin.emailDelivery.status === 'sent' ? (
                <>
                  <Mail size={13} style={{ color: 'var(--accent)' }} />
                  <span>Access instructions emailed to {createdPin.email}.</span>
                </>
              ) : (
                <>
                  <ShieldAlert size={13} style={{ color: 'var(--medium)' }} />
                  <span>
                    Email delivery {createdPin.emailDelivery.status}: share the Access PIN manually.
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAdd}
          className="share-card-enter"
          style={{
            padding: 16,
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))',
              gap: 12,
            }}
          >
            <div>
              <label className="label" htmlFor="rec-name-field">
                Recipient Name
              </label>
              <input
                id="rec-name-field"
                type="text"
                required
                className="input"
                placeholder="e.g. Priya Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: '100%' }}
              />
            </div>
            <div>
              <label className="label" htmlFor="rec-email-field">
                Recipient Email
              </label>
              <input
                id="rec-email-field"
                type="email"
                required
                className="input"
                placeholder="e.g. priya@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: '100%' }}
              />
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))',
              gap: 14,
            }}
          >
            <div>
              <span className="label" style={{ display: 'block', marginBottom: 6 }}>
                Access PIN (4-Digit Reusable)
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <button
                  type="button"
                  onClick={() => setPinMode('random')}
                  className="btn btn-ghost"
                  style={{
                    fontSize: 12,
                    padding: '5px 10px',
                    borderColor: pinMode === 'random' ? 'var(--accent)' : 'var(--border)',
                    color: pinMode === 'random' ? 'var(--accent)' : 'var(--text-secondary)',
                    background: pinMode === 'random' ? 'var(--accent-subtle)' : 'transparent',
                  }}
                >
                  Auto-Generate
                </button>
                <button
                  type="button"
                  onClick={() => setPinMode('custom')}
                  className="btn btn-ghost"
                  style={{
                    fontSize: 12,
                    padding: '5px 10px',
                    borderColor: pinMode === 'custom' ? 'var(--accent)' : 'var(--border)',
                    color: pinMode === 'custom' ? 'var(--accent)' : 'var(--text-secondary)',
                    background: pinMode === 'custom' ? 'var(--accent-subtle)' : 'transparent',
                  }}
                >
                  Custom PIN
                </button>
              </div>
              {pinMode === 'custom' && (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  className="input"
                  placeholder="4-digit PIN (e.g. 4829)"
                  value={customPin}
                  onChange={(e) => setCustomPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  style={{ width: '100%', fontFamily: 'monospace', letterSpacing: '0.2em' }}
                />
              )}
            </div>

            <div>
              <span className="label" style={{ display: 'block', marginBottom: 6 }}>
                Access Duration
              </span>
              <ValidityPicker
                mode={accessType}
                onModeChange={setAccessType}
                durationValue={durationVal}
                onDurationValueChange={setDurationVal}
                durationUnit={durationUnit}
                onDurationUnitChange={setDurationUnit}
                customDate={customDate}
                onCustomDateChange={setCustomDate}
                allowLifetime
                startMode={startMode}
                onStartModeChange={setStartMode}
                customStartDate={customStartDate}
                onCustomStartDateChange={setCustomStartDate}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" onClick={onCloseAddForm} className="btn btn-ghost">
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary"
              style={{ background: 'var(--accent)', color: '#000000', fontWeight: 800, gap: 6 }}
            >
              <KeyRound size={14} />
              {submitting ? 'Creating...' : 'Create Access'}
            </button>
          </div>
        </form>
      )}

      {recipients.length === 0 ? (
        <div
          style={{
            padding: '32px 16px',
            textAlign: 'center',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed var(--border)',
            color: 'var(--text-secondary)',
            fontSize: 13.5,
          }}
        >
          No email recipients added yet.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {recipients.map((rec) => {
            const isActive =
              rec.effectiveStatus === 'active' || rec.effectiveStatus === 'expiring_soon';
            const initials = rec.name
              .split(' ')
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() || '')
              .join('');

            return (
              <div
                key={rec._id}
                className="share-interactive-card"
                style={{
                  padding: '14px 16px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 260px' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: '50%',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      color: 'var(--accent)',
                      fontSize: 12.5,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {initials || '?'}
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
                        {rec.name}
                      </span>
                      <ShareStatusBadge status={rec.effectiveStatus} />
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        color: 'var(--text-secondary)',
                        marginTop: 2,
                        wordBreak: 'break-all',
                      }}
                    >
                      {rec.email}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 14,
                        flexWrap: 'wrap',
                        marginTop: 5,
                        fontSize: 11.5,
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>
                        Expires:{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {rec.expiresAtIST || 'Lifetime'}
                        </strong>
                      </span>
                      <span>Last activity: {rec.lastAccessedAtIST || 'Never'}</span>
                      <span>
                        Sessions:{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {rec.activeSessionCount}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {isActive && (rec.accessUrl || rec.portalToken) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const url =
                          rec.accessUrl ||
                          (typeof window !== 'undefined' && rec.portalToken
                            ? `${window.location.origin}/status/${rec.portalToken}`
                            : '');
                        if (url && (await copyToClipboard(url))) {
                          setCopiedRecipientId(rec._id);
                          setTimeout(() => setCopiedRecipientId(null), 2000);
                        }
                      }}
                      className="btn btn-ghost"
                      style={{ fontSize: 12.5, gap: 5 }}
                    >
                      {copiedRecipientId === rec._id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedRecipientId === rec._id ? 'Copied URL' : 'Copy URL'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenDetails(rec)}
                    className="btn btn-ghost"
                    style={{ fontSize: 12.5, gap: 5 }}
                  >
                    <Eye size={13} />
                    View Details
                  </button>

                  {isActive && (
                    <button
                      type="button"
                      onClick={() => onRequestRevoke(rec)}
                      className="btn btn-ghost"
                      style={{
                        fontSize: 12.5,
                        color: 'var(--high)',
                        borderColor: 'rgba(239, 68, 68, 0.35)',
                      }}
                    >
                      Revoke Access
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
