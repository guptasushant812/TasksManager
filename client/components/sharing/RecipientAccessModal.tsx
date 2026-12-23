'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Clock, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { getDefaultCustomISTInput, istInputToUtcIso } from '@/lib/sharingUtils';
import { DurationUnit, RecipientAccessType, RecipientItem } from '@/types/sharing';
import ValidityPicker from './ValidityPicker';

interface RecipientAccessModalProps {
  open: boolean;
  mode: 'extend' | 'edit' | 'restore';
  recipient: RecipientItem | null;
  onClose: () => void;
  onSuccess: (updated: RecipientItem, message: string) => void;
  onError: (message: string) => void;
}

export default function RecipientAccessModal({
  open,
  mode,
  recipient,
  onClose,
  onSuccess,
  onError,
}: RecipientAccessModalProps) {
  const [updateKind, setUpdateKind] = useState<'set' | 'extend'>('set');
  const [accessChoice, setAccessChoice] = useState<RecipientAccessType>('duration');
  const [durationValue, setDurationValue] = useState<number>(7);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('days');
  const [customDateTime, setCustomDateTime] = useState<string>(() => getDefaultCustomISTInput(24 * 7));
  const [startMode, setStartMode] = useState<'now' | 'scheduled'>('now');
  const [customStartDate, setCustomStartDate] = useState<string>(() => getDefaultCustomISTInput(1));
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(open && Boolean(recipient), dialogRef);

  const recipientId = recipient?._id ?? null;

  useEffect(() => {
    if (!open || !recipient) return;
    setUpdateKind(mode === 'extend' ? 'extend' : 'set');
    if (mode === 'edit' && recipient.accessType === 'lifetime') {
      setAccessChoice('lifetime');
    } else if (mode === 'edit' && recipient.accessType === 'custom_date') {
      setAccessChoice('custom_date');
    } else {
      setAccessChoice('duration');
    }
    setDurationValue(recipient.durationValue && recipient.durationValue > 0 ? recipient.durationValue : 7);
    setDurationUnit(
      recipient.durationUnit && recipient.durationUnit !== 'custom' ? recipient.durationUnit : 'days'
    );
    setCustomDateTime(getDefaultCustomISTInput(24 * 7));
    const hasFutureStart =
      recipient.startsAt && new Date(recipient.startsAt).getTime() > Date.now();
    setStartMode(hasFutureStart ? 'scheduled' : 'now');
    setCustomStartDate(getDefaultCustomISTInput(1));
    // Intentionally keyed on recipientId so parent object refreshes do not reset the selected tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, recipientId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!open || !recipient || typeof document === 'undefined') return null;

  const title = mode === 'restore' ? 'Restore Recipient Access' : 'Manage Recipient Access';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    let customExpiresAt: string | undefined;
    if (accessChoice === 'custom_date') {
      const utcIso = istInputToUtcIso(customDateTime);
      if (!utcIso || new Date(utcIso).getTime() <= Date.now()) {
        onError('Please select a future expiration date and time in IST.');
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

    const safeDuration = Math.max(1, Math.floor(Number(durationValue) || 1));
    const effectiveMode = mode === 'restore' ? 'restore' : updateKind;

    setSaving(true);
    try {
      const payload = {
        mode: effectiveMode,
        accessType: accessChoice,
        durationUnit: accessChoice === 'duration' ? durationUnit : undefined,
        durationValue: accessChoice === 'duration' ? safeDuration : undefined,
        customStartsAt,
        customExpiresAt,
      };

      const updated = await apiFetch<RecipientItem>(
        `/api/sharing/recipients/${recipient._id}/access`,
        { method: 'PATCH', body: payload }
      );
      onSuccess(
        updated,
        mode === 'restore'
          ? `Restored access for ${recipient.name}.`
          : `Updated access for ${recipient.name}.`
      );
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update recipient access.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="share-modal-overlay" style={{ zIndex: 1300 }}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="share-modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recipient-access-modal-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 480,
          width: 'min(480px, calc(100vw - 24px))',
          margin: 'auto',
          padding: 0,
          overflow: 'hidden',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 18px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn btn-ghost"
              style={{ height: 30, padding: '0 10px', fontSize: 12.5, gap: 5 }}
            >
              <ArrowLeft size={13} />
              Back
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Clock size={16} style={{ color: 'var(--accent)' }} />
              <h3
                id="recipient-access-modal-title"
                style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text-primary)' }}
              >
                {title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close access modal"
            style={{
              width: 30,
              height: 30,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--accent-subtle)',
                border: '1px solid rgba(16, 185, 129, 0.22)',
                fontSize: 12.5,
                color: 'var(--text-secondary)',
              }}
            >
              <strong style={{ color: 'var(--accent)' }}>
                {recipient.name} ({recipient.email})
              </strong>
              {recipient.expiresAtIST && (
                <div style={{ marginTop: 3 }}>
                  Current expiration: <strong>{recipient.expiresAtIST}</strong>
                </div>
              )}
            </div>

            {mode !== 'restore' && (
              <div>
                <span className="label" style={{ display: 'block', marginBottom: 6 }}>
                  Action Type
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {([
                    { value: 'set', label: 'Set Policy / Window' },
                    { value: 'extend', label: 'Extend Current Expiry' },
                  ] as const).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setUpdateKind(item.value)}
                      className="btn btn-ghost"
                      style={{
                        padding: '5px 10px',
                        fontSize: 12,
                        borderColor: updateKind === item.value ? 'var(--accent)' : 'var(--border)',
                        color: updateKind === item.value ? 'var(--accent)' : 'var(--text-secondary)',
                        background: updateKind === item.value ? 'var(--accent-subtle)' : 'var(--bg-elevated)',
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <span className="label" style={{ display: 'block', marginBottom: 8 }}>
                Validity Rule
              </span>
              <ValidityPicker
                mode={accessChoice}
                onModeChange={setAccessChoice}
                durationValue={durationValue}
                onDurationValueChange={setDurationValue}
                durationUnit={durationUnit}
                onDurationUnitChange={setDurationUnit}
                customDate={customDateTime}
                onCustomDateChange={setCustomDateTime}
                allowLifetime
                durationLabel={updateKind === 'extend' ? 'Add Duration' : 'Relative Duration'}
                startMode={updateKind === 'extend' ? undefined : startMode}
                onStartModeChange={updateKind === 'extend' ? undefined : setStartMode}
                customStartDate={customStartDate}
                onCustomStartDateChange={setCustomStartDate}
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '12px 20px',
              borderTop: '1px solid var(--border)',
              background: 'var(--bg-surface)',
            }}
          >
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
              style={{
                background: 'var(--accent)',
                color: '#000000',
                fontWeight: 800,
                minHeight: 38,
                padding: '7px 18px',
              }}
            >
              {saving ? 'Saving...' : mode === 'restore' ? 'Restore Access' : 'Save Access'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
