'use client';
import { DURATION_UNITS } from '@/lib/sharingUtils';
import { DurationUnit, RecipientAccessType } from '@/types/sharing';

interface ValidityPickerProps {
  mode: RecipientAccessType;
  onModeChange: (mode: RecipientAccessType) => void;
  durationValue: number;
  onDurationValueChange: (val: number) => void;
  durationUnit: DurationUnit;
  onDurationUnitChange: (unit: DurationUnit) => void;
  customDate: string;
  onCustomDateChange: (val: string) => void;
  allowLifetime?: boolean;
  durationLabel?: string;
  startMode?: 'now' | 'scheduled';
  onStartModeChange?: (mode: 'now' | 'scheduled') => void;
  customStartDate?: string;
  onCustomStartDateChange?: (val: string) => void;
}

export default function ValidityPicker({
  mode,
  onModeChange,
  durationValue,
  onDurationValueChange,
  durationUnit,
  onDurationUnitChange,
  customDate,
  onCustomDateChange,
  allowLifetime = false,
  durationLabel = 'Relative',
  startMode,
  onStartModeChange,
  customStartDate,
  onCustomStartDateChange,
}: ValidityPickerProps) {
  const options: { value: RecipientAccessType; label: string }[] = [
    { value: 'duration', label: durationLabel },
    { value: 'custom_date', label: 'Custom (IST)' },
    ...(allowLifetime ? [{ value: 'lifetime' as const, label: 'Lifetime' }] : []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="share-filter-pills">
        {options.map((opt) => {
          const active = mode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onModeChange(opt.value)}
              className="share-filter-pill"
              data-active={active ? 'true' : 'false'}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {mode === 'duration' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            id="validity-duration-value"
            name="durationValue"
            type="number"
            min={1}
            max={365}
            aria-label="Duration value"
            className="input"
            value={durationValue}
            onChange={(e) => onDurationValueChange(Math.max(1, Number(e.target.value) || 1))}
            style={{ width: 72, color: 'var(--text-primary)' }}
          />
          <div className="share-filter-pills" role="group" aria-label="Duration unit">
            {DURATION_UNITS.map((u) => {
              const active = durationUnit === u.value;
              return (
                <button
                  key={u.value}
                  type="button"
                  onClick={() => onDurationUnitChange(u.value)}
                  aria-pressed={active}
                  className="share-filter-pill"
                  data-active={active ? 'true' : 'false'}
                >
                  {u.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mode === 'custom_date' && (
        <input
          id="validity-custom-expiry"
          name="customExpiresAt"
          type="datetime-local"
          aria-label="Custom expiration date and time in IST"
          className="input"
          value={customDate}
          onChange={(e) => onCustomDateChange(e.target.value)}
          style={{ width: '100%' }}
        />
      )}

      {mode === 'lifetime' && (
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Remains active until manually revoked or regenerated.
        </div>
      )}

      {onStartModeChange && onCustomStartDateChange && (
        <div
          style={{
            marginTop: 2,
            paddingTop: 8,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div className="share-filter-pills">
            <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, marginRight: 2 }}>
              Activation:
            </span>
            {(['now', 'scheduled'] as const).map((opt) => {
              const active = (startMode || 'now') === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onStartModeChange(opt)}
                  className="share-filter-pill"
                  data-active={active ? 'true' : 'false'}
                >
                  {opt === 'now' ? 'Start Immediately' : 'Schedule Start (IST)'}
                </button>
              );
            })}
          </div>
          {startMode === 'scheduled' && (
            <input
              id="validity-scheduled-start"
              name="customStartsAt"
              type="datetime-local"
              aria-label="Scheduled start date and time in IST"
              className="input"
              value={customStartDate || ''}
              onChange={(e) => onCustomStartDateChange(e.target.value)}
              style={{ width: '100%' }}
            />
          )}
        </div>
      )}
    </div>
  );
}
