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
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {options.map((opt) => {
          const active = mode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onModeChange(opt.value)}
              className="btn btn-ghost"
              style={{
                fontSize: 12,
                padding: '5px 10px',
                borderColor: active ? 'var(--accent)' : 'var(--border)',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                background: active ? 'var(--accent-subtle)' : 'transparent',
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {mode === 'duration' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="number"
            min={1}
            max={365}
            aria-label="Duration value"
            className="input"
            value={durationValue}
            onChange={(e) => onDurationValueChange(Math.max(1, Number(e.target.value) || 1))}
            style={{ width: 80 }}
          />
          <select
            aria-label="Duration unit"
            className="input"
            value={durationUnit}
            onChange={(e) => onDurationUnitChange(e.target.value as DurationUnit)}
            style={{ flex: '1 1 110px' }}
          >
            {DURATION_UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {mode === 'custom_date' && (
        <input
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
            marginTop: 4,
            paddingTop: 8,
            borderTop: '1px dashed var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
              Activation:
            </span>
            {(['now', 'scheduled'] as const).map((opt) => {
              const active = (startMode || 'now') === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onStartModeChange(opt)}
                  className="btn btn-ghost"
                  style={{
                    fontSize: 11.5,
                    padding: '3px 9px',
                    borderColor: active ? 'var(--accent)' : 'var(--border)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    background: active ? 'var(--accent-subtle)' : 'transparent',
                  }}
                >
                  {opt === 'now' ? 'Start Immediately' : 'Schedule Start (IST)'}
                </button>
              );
            })}
          </div>
          {startMode === 'scheduled' && (
            <input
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
