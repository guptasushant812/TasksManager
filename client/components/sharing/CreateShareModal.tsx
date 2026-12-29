'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Copy,
  Globe,
  Mail,
  Plus,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import {
  copyToClipboard,
  getDefaultCustomISTInput,
  istInputToUtcIso,
} from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import {
  DurationUnit,
  EmailDeliveryResult,
  PublicLinkConfig,
  RecipientAccessType,
  RecipientItem,
  ShareCreationMethod,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import ValidityPicker from './ValidityPicker';

interface CreateShareModalProps {
  open: boolean;
  initialMethod?: ShareCreationMethod;
  lockedMethod?: boolean;
  publicLink: PublicLinkConfig | null;
  onClose: () => void;
  onCreated: () => Promise<void>;
  onError: (msg: string, existingRecipient?: RecipientItem | null) => void;
  recipients: RecipientItem[];
}

interface CreatedShareResult {
  method: ShareCreationMethod;
  title: string;
  shareUrl: string | null;
  expiresLabel: string;
  pin?: string;
  recipientEmail?: string;
  emailDelivery?: EmailDeliveryResult;
}

const METHOD_OPTIONS: {
  id: ShareCreationMethod;
  title: string;
  description: string;
  icon: typeof Globe;
}[] = [
  {
    id: 'public_lifetime',
    title: 'Public link',
    description: 'Anyone with the link can view until turned off.',
    icon: Globe,
  },
  {
    id: 'temporary_link',
    title: 'Temporary link',
    description: 'Expires automatically at your chosen time.',
    icon: Clock,
  },
  {
    id: 'private_recipient',
    title: 'Specific person',
    description: 'Email and 4-digit PIN required to view.',
    icon: UserCheck,
  },
];

export default function CreateShareModal({
  open,
  initialMethod = 'private_recipient',
  lockedMethod = false,
  publicLink,
  onClose,
  onCreated,
  onError,
  recipients,
}: CreateShareModalProps) {
  const { shouldRender, isClosing } = useAnimatedPresence(open, 180);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(open, dialogRef);

  const [method, setMethod] = useState<ShareCreationMethod>('private_recipient');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatedShareResult | null>(null);
  const [pendingTempPayload, setPendingTempPayload] = useState<Record<string, unknown> | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPin, setCopiedPin] = useState(false);

  const [tempLabel, setTempLabel] = useState('');
  const [tempMode, setTempMode] = useState<RecipientAccessType>('duration');
  const [tempDurationVal, setTempDurationVal] = useState(7);
  const [tempDurationUnit, setTempDurationUnit] = useState<DurationUnit>('days');
  const [tempCustomDate, setTempCustomDate] = useState(() => getDefaultCustomISTInput(24));
  const [tempStartMode, setTempStartMode] = useState<'now' | 'scheduled'>('now');
  const [tempCustomStart, setTempCustomStart] = useState(() => getDefaultCustomISTInput(1));

  const [recName, setRecName] = useState('');
  const [recEmail, setRecEmail] = useState('');
  const [pinMode, setPinMode] = useState<'random' | 'custom'>('random');
  const [customPin, setCustomPin] = useState('');
  const [recAccessType, setRecAccessType] = useState<RecipientAccessType>('duration');
  const [recDurationVal, setRecDurationVal] = useState(7);
  const [recDurationUnit, setRecDurationUnit] = useState<DurationUnit>('days');
  const [recCustomDate, setRecCustomDate] = useState(() => getDefaultCustomISTInput(24 * 7));
  const [recStartMode, setRecStartMode] = useState<'now' | 'scheduled'>('now');
  const [recCustomStart, setRecCustomStart] = useState(() => getDefaultCustomISTInput(1));

  const publicEnabled = Boolean(publicLink?.isEnabled && !publicLink?.revokedAt);

  const resetForm = () => {
    setLocalError(null);
    setResult(null);
    setPendingTempPayload(null);
    setCopiedUrl(false);
    setCopiedPin(false);
    setTempLabel('');
    setTempMode('duration');
    setTempDurationVal(7);
    setTempDurationUnit('days');
    setTempCustomDate(getDefaultCustomISTInput(24));
    setTempStartMode('now');
    setTempCustomStart(getDefaultCustomISTInput(1));
    setRecName('');
    setRecEmail('');
    setPinMode('random');
    setCustomPin('');
    setRecAccessType('duration');
    setRecDurationVal(7);
    setRecDurationUnit('days');
    setRecCustomDate(getDefaultCustomISTInput(24 * 7));
    setRecStartMode('now');
    setRecCustomStart(getDefaultCustomISTInput(1));
  };

  useEffect(() => {
    if (open) {
      resetForm();
      setMethod(initialMethod);
    }
  }, [open, initialMethod]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !pendingTempPayload) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, pendingTempPayload, onClose]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const executeCreateTempLink = async (
    payload: Record<string, unknown>,
    enablePublicFirst: boolean
  ) => {
    setSubmitting(true);
    setLocalError(null);
    try {
      if (enablePublicFirst) {
        await apiFetch<PublicLinkConfig>('/api/sharing/public', {
          method: 'PUT',
          body: { isEnabled: true, mode: 'lifetime' },
        });
      }
      const created = await apiFetch<TemporaryShareLinkItem>('/api/sharing/temporary-links', {
        method: 'POST',
        body: payload,
      });
      setPendingTempPayload(null);
      await onCreated();
      showSuccessToast('Temporary link created');
      setResult({
        method: 'temporary_link',
        title: created.label ? `Temporary Link: ${created.label}` : 'Temporary Link Created',
        shareUrl: created.shareUrl || null,
        expiresLabel: created.expiresAtIST || 'Scheduled expiration',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create temporary link.';
      setLocalError(msg);
      setPendingTempPayload(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setLocalError(null);

    if (method === 'public_lifetime') {
      setSubmitting(true);
      try {
        const updated = await apiFetch<PublicLinkConfig>('/api/sharing/public', {
          method: 'PUT',
          body: { isEnabled: true, mode: 'lifetime' },
        });
        await onCreated();
        showSuccessToast(publicEnabled ? 'Public link is active' : 'Public sharing enabled');
        setResult({
          method: 'public_lifetime',
          title: 'Permanent Public Link Ready',
          shareUrl: updated.shareUrl || null,
          expiresLabel: 'No expiration (active until turned off or regenerated)',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to enable public link.';
        setLocalError(msg);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (method === 'temporary_link') {
      let customStartsAt: string | undefined;
      if (tempStartMode === 'scheduled') {
        const startIso = istInputToUtcIso(tempCustomStart);
        if (!startIso) {
          setLocalError('Please select a valid scheduled start date and time in IST.');
          return;
        }
        customStartsAt = startIso;
      }

      let payload: Record<string, unknown>;
      if (tempMode === 'custom_date') {
        const utcIso = istInputToUtcIso(tempCustomDate);
        if (!utcIso || new Date(utcIso).getTime() <= Date.now()) {
          setLocalError('Please select a future expiration date and time in IST.');
          return;
        }
        payload = {
          label: tempLabel.trim() || undefined,
          customExpiresAt: utcIso,
          customStartsAt,
        };
      } else {
        payload = {
          label: tempLabel.trim() || undefined,
          durationUnit: tempDurationUnit,
          durationValue: Math.max(1, Math.floor(Number(tempDurationVal) || 1)),
          customStartsAt,
        };
      }

      if (!publicEnabled) {
        setPendingTempPayload(payload);
        return;
      }

      await executeCreateTempLink(payload, false);
      return;
    }

    const cleanName = recName.trim();
    const cleanEmail = recEmail.trim().toLowerCase();
    if (!cleanName) {
      setLocalError('Recipient name is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid recipient email address.');
      return;
    }
    if (pinMode === 'custom' && !/^\d{4}$/.test(customPin.trim())) {
      setLocalError('Custom Access PIN must be exactly 4 numeric digits.');
      return;
    }

    let customExpiresAt: string | undefined;
    if (recAccessType === 'custom_date') {
      const utcIso = istInputToUtcIso(recCustomDate);
      if (!utcIso || new Date(utcIso).getTime() <= Date.now()) {
        setLocalError('Please select a future custom expiration date and time in IST.');
        return;
      }
      customExpiresAt = utcIso;
    }

    let customStartsAt: string | undefined;
    if (recStartMode === 'scheduled') {
      const startIso = istInputToUtcIso(recCustomStart);
      if (!startIso) {
        setLocalError('Please enter a valid scheduled start date and time in IST.');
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
          accessType: recAccessType,
          durationUnit: recAccessType === 'duration' ? recDurationUnit : undefined,
          durationValue:
            recAccessType === 'duration'
              ? Math.max(1, Math.floor(Number(recDurationVal) || 1))
              : undefined,
          customStartsAt,
          customExpiresAt,
        },
      });
      await onCreated();
      showSuccessToast(`Access created for ${created.name}`);
      setResult({
        method: 'private_recipient',
        title: `Access Ready for ${created.name}`,
        shareUrl:
          created.accessUrl ||
          (created.portalToken && typeof window !== 'undefined'
            ? `${window.location.origin}/status/${created.portalToken}`
            : null),
        expiresLabel: created.expiresAtIST || 'Lifetime Access',
        pin: created.generatedPin,
        recipientEmail: created.email,
        emailDelivery: created.emailDelivery,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create recipient access.';
      const match = recipients.find((r) => r.email.toLowerCase() === cleanEmail) || null;
      setLocalError(msg);
      if (match) {
        onError(msg, match);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="share-modal-overlay"
      data-closing={isClosing ? 'true' : 'false'}
      style={{ zIndex: 1200 }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="share-modal-box share-create-modal-box"
        data-closing={isClosing ? 'true' : 'false'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-share-modal-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 620,
          width: 'min(620px, calc(100vw - 20px))',
          maxHeight: '94dvh',
          display: 'flex',
          flexDirection: 'column',
          margin: 'auto',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        <div
          className="share-modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
            flexShrink: 0,
          }}
        >
          <div>
            <h2 id="create-share-modal-title" className="share-modal-title" style={{ margin: 0 }}>
              {result
                ? result.title
                : lockedMethod && method === 'temporary_link'
                ? 'Create Temporary Link'
                : lockedMethod && method === 'private_recipient'
                ? 'Add Person'
                : 'Create Share'}
            </h2>
            <p className="share-modal-desc">
              {result
                ? 'Share these details with your viewer.'
                : lockedMethod && method === 'temporary_link'
                ? 'Set when this temporary link should stop working.'
                : lockedMethod && method === 'private_recipient'
                ? 'Invite someone with their email and a 4-digit PIN.'
                : 'Choose who can view your read-only board and for how long.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close create share modal"
            className="share-modal-close-btn"
          >
            <X size={16} />
          </button>
        </div>

        {result ? (
          <>
            <div
              className="share-modal-body ai-modal-content-scroll scroll-area"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              {result.shareUrl && (
                <div className="share-result-block">
                  <span className="share-field-label">Shareable link</span>
                  <div className="share-url-row" style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      readOnly
                      aria-label="Created share URL"
                      className="input share-url-readonly-input"
                      value={result.shareUrl}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      style={{ flex: 1, height: 'auto', padding: '8px 10px', border: '1px solid var(--border)' }}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (result.shareUrl && (await copyToClipboard(result.shareUrl))) {
                          setCopiedUrl(true);
                          showSuccessToast('Link copied to clipboard');
                          setTimeout(() => setCopiedUrl(false), 2000);
                        }
                      }}
                      className="btn share-primary-btn"
                    >
                      {copiedUrl ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.75} />}
                      <span>{copiedUrl ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>
                </div>
              )}

              {result.pin && (
                <div
                  className="share-result-block"
                  style={{
                    background: 'var(--accent-subtle)',
                    borderColor: 'color-mix(in srgb, var(--accent) 35%, transparent)',
                  }}
                >
                  <span
                    className="share-field-label"
                    style={{ color: 'var(--accent)' }}
                  >
                    Reusable 4-digit Access PIN
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span className="share-pin-display">{result.pin}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (result.pin && (await copyToClipboard(result.pin))) {
                          setCopiedPin(true);
                          showSuccessToast('Access PIN copied');
                          setTimeout(() => setCopiedPin(false), 2000);
                        }
                      }}
                      className="btn btn-ghost share-compact-btn"
                    >
                      {copiedPin ? <Check size={13} strokeWidth={2} /> : <Copy size={13} strokeWidth={1.75} />}
                      <span>{copiedPin ? 'Copied PIN' : 'Copy PIN'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="share-result-meta">
                <div>
                  <span className="share-field-label" style={{ marginBottom: 2 }}>
                    Access expires
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                    {result.expiresLabel}
                  </span>
                </div>

                {result.emailDelivery && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 12.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {result.emailDelivery.status === 'sent' ? (
                      <>
                        <Mail size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        <span>Access instructions emailed to {result.recipientEmail}.</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert size={14} style={{ color: 'var(--medium)', flexShrink: 0 }} />
                        <span>
                          Email delivery {result.emailDelivery.status}: share the link and PIN manually.
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div
              className="share-modal-footer"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                borderTop: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
                flexShrink: 0,
              }}
            >
              <button type="button" onClick={resetForm} className="btn btn-ghost">
                Create Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn share-primary-btn"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
          >
            <div
              className="share-modal-body ai-modal-content-scroll scroll-area"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              {localError && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--high-bg)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: 'var(--high)',
                    fontSize: 12.5,
                  }}
                >
                  {localError}
                </div>
              )}

              {!lockedMethod && (
                <div>
                  <span className="share-field-label" style={{ marginBottom: 8 }}>
                    Who can access
                  </span>
                  <div className="share-method-grid">
                    {METHOD_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const selected = method === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setMethod(opt.id);
                            setLocalError(null);
                          }}
                          className="share-method-card"
                          data-selected={selected ? 'true' : 'false'}
                          aria-pressed={selected}
                        >
                          <div className="share-method-card-head">
                            <Icon
                              size={15}
                              strokeWidth={1.75}
                              style={{ color: selected ? 'var(--accent)' : 'var(--text-secondary)', flexShrink: 0 }}
                            />
                            <span className="share-method-card-title">{opt.title}</span>
                          </div>
                          <p className="share-method-card-desc">{opt.description}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {method === 'public_lifetime' && (
                <div className="share-conditional-panel">
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    {publicEnabled
                      ? 'Public Sharing is already active. Clicking below will confirm and display your permanent public link.'
                      : 'This will turn on Public Sharing and generate your permanent read-only link.'}
                  </div>
                </div>
              )}

              {method === 'temporary_link' && (
                <div className="share-conditional-panel">
                  {!publicEnabled && (
                    <div
                      style={{
                        padding: '9px 11px',
                        borderRadius: 'var(--radius-md)',
                        background: 'rgba(245, 158, 11, 0.1)',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                        color: 'var(--medium)',
                        fontSize: 12,
                        lineHeight: 1.45,
                      }}
                    >
                      Public Sharing is currently turned off. Temporary Links require Public Sharing to be
                      enabled, and turning Public Sharing off pauses both the permanent Public Link
                      and all Temporary Links. You will be asked to confirm before enabling it.
                    </div>
                  )}

                  <div>
                    <label className="share-field-label" htmlFor="create-temp-label">
                      Link label (optional)
                    </label>
                    <input
                      id="create-temp-label"
                      type="text"
                      maxLength={80}
                      className="input"
                      placeholder="e.g. Client Friday Review"
                      value={tempLabel}
                      onChange={(e) => setTempLabel(e.target.value)}
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <span className="share-field-label">
                      How long should it remain active?
                    </span>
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
                  </div>
                </div>
              )}

              {method === 'private_recipient' && (
                <div className="share-conditional-panel">
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))',
                      gap: 12,
                    }}
                  >
                    <div>
                      <label className="share-field-label" htmlFor="create-rec-name">
                        Person&apos;s name
                      </label>
                      <input
                        id="create-rec-name"
                        name="recipientName"
                        type="text"
                        required
                        className="input"
                        placeholder="e.g. Priya Sharma"
                        value={recName}
                        onChange={(e) => setRecName(e.target.value)}
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div>
                      <label className="share-field-label" htmlFor="create-rec-email">
                        Email address
                      </label>
                      <input
                        id="create-rec-email"
                        name="recipientEmail"
                        type="email"
                        required
                        className="input"
                        placeholder="e.g. priya@example.com"
                        value={recEmail}
                        onChange={(e) => setRecEmail(e.target.value)}
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>

                  <div>
                    <span className="share-field-label">
                      4-digit Access PIN
                    </span>
                    <div className="share-filter-pills" style={{ marginBottom: pinMode === 'custom' ? 8 : 0 }}>
                      <button
                        type="button"
                        onClick={() => setPinMode('random')}
                        className="share-filter-pill"
                        data-active={pinMode === 'random' ? 'true' : 'false'}
                      >
                        Auto-Generate
                      </button>
                      <button
                        type="button"
                        onClick={() => setPinMode('custom')}
                        className="share-filter-pill"
                        data-active={pinMode === 'custom' ? 'true' : 'false'}
                      >
                        Set Custom PIN
                      </button>
                    </div>
                    {pinMode === 'custom' && (
                      <input
                        id="create-rec-custom-pin"
                        name="customPin"
                        aria-label="Custom 4-digit Access PIN"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        className="input"
                        placeholder="Enter 4 digits (e.g. 4829)"
                        value={customPin}
                        onChange={(e) => setCustomPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        style={{
                          width: '100%',
                          fontFamily: 'var(--font-jetbrains), ui-monospace, SFMono-Regular, monospace',
                          letterSpacing: '0.2em',
                        }}
                      />
                    )}
                  </div>

                  <div>
                    <span className="share-field-label">
                      How long should access remain active?
                    </span>
                    <ValidityPicker
                      mode={recAccessType}
                      onModeChange={setRecAccessType}
                      durationValue={recDurationVal}
                      onDurationValueChange={setRecDurationVal}
                      durationUnit={recDurationUnit}
                      onDurationUnitChange={setRecDurationUnit}
                      customDate={recCustomDate}
                      onCustomDateChange={setRecCustomDate}
                      allowLifetime
                      durationLabel="Relative Duration"
                      startMode={recStartMode}
                      onStartModeChange={setRecStartMode}
                      customStartDate={recCustomStart}
                      onCustomStartDateChange={setRecCustomStart}
                    />
                  </div>
                </div>
              )}
            </div>

            <div
              className="share-modal-footer"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                borderTop: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="btn btn-ghost"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn share-primary-btn"
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                <span>
                  {submitting
                    ? 'Creating...'
                    : method === 'public_lifetime'
                    ? publicEnabled
                      ? 'Show Public Link'
                      : 'Enable Public Link'
                    : method === 'temporary_link'
                    ? 'Create Temporary Link'
                    : 'Create Access'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>

      <ShareConfirmDialog
        open={pendingTempPayload !== null}
        title="Enable Public Sharing & Create Temporary Link?"
        description="Temporary Links require Public Sharing to be turned on. Enabling Public Sharing also activates the permanent Public Link, and turning Public Sharing off later pauses both the permanent Public Link and all Temporary Links (re-enabling restores only eligible, unexpired, non-revoked links)."
        confirmLabel="Enable & Create Link"
        variant="amber"
        loading={submitting}
        onConfirm={() => {
          if (pendingTempPayload) {
            void executeCreateTempLink(pendingTempPayload, true);
          }
        }}
        onCancel={() => {
          if (!submitting) {
            setPendingTempPayload(null);
          }
        }}
      />
    </div>,
    document.body
  );
}
