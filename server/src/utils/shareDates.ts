import { getISTDateParts } from './istDate';

export type DurationUnit = 'days' | 'weeks' | 'months' | 'years';
export type RecipientAccessType = 'lifetime' | 'duration' | 'custom_date';
export type PublicShareMode = 'lifetime' | 'temporary';
export type EffectiveRecipientStatus = 'active' | 'scheduled' | 'expiring_soon' | 'expired' | 'revoked';

export const DURATION_LIMITS: Record<DurationUnit, number> = {
  days: 3650,
  weeks: 520,
  months: 120,
  years: 10,
};

export const EXPIRING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

export class ShareDateValidationError extends Error {
  status: number;

  constructor(message: string) {
    super(message);
    this.name = 'ShareDateValidationError';
    this.status = 400;
  }
}

export function isValidDurationUnit(unit: unknown): unit is DurationUnit {
  return unit === 'days' || unit === 'weeks' || unit === 'months' || unit === 'years';
}

export function validateDurationInput(unit: unknown, value: unknown): { unit: DurationUnit; value: number } {
  if (!isValidDurationUnit(unit)) {
    throw new ShareDateValidationError('Duration unit must be days, weeks, months, or years.');
  }

  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ShareDateValidationError('Duration value must be a whole number of at least 1.');
  }

  const maxVal = DURATION_LIMITS[unit];
  if (parsed > maxVal) {
    throw new ShareDateValidationError(`Duration value for ${unit} cannot exceed ${maxVal}.`);
  }

  return { unit, value: parsed };
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function buildDateFromISTWallClock(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  offset: string
): Date {
  const iso =
    `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` +
    `T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.${String(millisecond).padStart(3, '0')}${offset}`;
  return new Date(iso);
}

/**
 * Adds a calendar duration in IST and clamps month-end / leap-day overflows
 * (for example, Jan 31 + 1 month resolves to Feb 28/29 rather than Mar 3).
 */
export function addDurationInIST(baseDate: Date, unit: DurationUnit, value: number): Date {
  const validated = validateDurationInput(unit, value);
  const parts = getISTDateParts(baseDate);
  if (!parts) {
    throw new ShareDateValidationError('Invalid base date for duration calculation.');
  }

  if (validated.unit === 'days' || validated.unit === 'weeks') {
    const deltaDays = validated.unit === 'weeks' ? validated.value * 7 : validated.value;
    const rolled = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
    return buildDateFromISTWallClock(
      rolled.getUTCFullYear(),
      rolled.getUTCMonth() + 1,
      rolled.getUTCDate(),
      parts.hour,
      parts.minute,
      parts.second,
      parts.millisecond,
      parts.offset
    );
  }

  if (validated.unit === 'months') {
    const totalMonths = parts.year * 12 + (parts.month - 1) + validated.value;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = (totalMonths % 12) + 1;
    const clampedDay = Math.min(parts.day, getDaysInMonth(targetYear, targetMonth));
    return buildDateFromISTWallClock(
      targetYear,
      targetMonth,
      clampedDay,
      parts.hour,
      parts.minute,
      parts.second,
      parts.millisecond,
      parts.offset
    );
  }

  const targetYear = parts.year + validated.value;
  const clampedDay = Math.min(parts.day, getDaysInMonth(targetYear, parts.month));
  return buildDateFromISTWallClock(
    targetYear,
    parts.month,
    clampedDay,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond,
    parts.offset
  );
}

export function parseValidatedDate(value: unknown, label: string): Date {
  if (!value) {
    throw new ShareDateValidationError(`${label} is required.`);
  }
  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(String(value));
  if (isNaN(parsed.getTime())) {
    throw new ShareDateValidationError(`${label} is not a valid date/time.`);
  }
  return parsed;
}

export interface AccessWindowInput {
  accessType: RecipientAccessType;
  durationUnit?: unknown;
  durationValue?: unknown;
  customStartsAt?: unknown;
  customExpiresAt?: unknown;
  now?: Date;
}

export interface CalculatedAccessWindow {
  accessType: RecipientAccessType;
  startsAt: Date;
  expiresAt: Date | null;
  durationUnit: DurationUnit | 'custom';
  durationValue: number | null;
}

export function calculateAccessWindow(input: AccessWindowInput): CalculatedAccessWindow {
  const now = input.now ? new Date(input.now.getTime()) : new Date();
  const startsAt = input.customStartsAt
    ? parseValidatedDate(input.customStartsAt, 'Start date/time')
    : now;

  if (input.accessType === 'lifetime') {
    return {
      accessType: 'lifetime',
      startsAt,
      expiresAt: null,
      durationUnit: 'days',
      durationValue: null,
    };
  }

  if (input.accessType === 'custom_date') {
    const expiresAt = parseValidatedDate(input.customExpiresAt, 'Custom expiration date/time');
    if (expiresAt.getTime() <= now.getTime()) {
      throw new ShareDateValidationError('Expiration date/time must be in the future.');
    }
    if (expiresAt.getTime() <= startsAt.getTime()) {
      throw new ShareDateValidationError('Expiration date/time must be after start date/time.');
    }
    return {
      accessType: 'custom_date',
      startsAt,
      expiresAt,
      durationUnit: 'custom',
      durationValue: null,
    };
  }

  const { unit, value } = validateDurationInput(input.durationUnit ?? 'days', input.durationValue ?? 7);
  const baseForExpiry = startsAt.getTime() > now.getTime() ? startsAt : now;
  const expiresAt = addDurationInIST(baseForExpiry, unit, value);

  return {
    accessType: 'duration',
    startsAt,
    expiresAt,
    durationUnit: unit,
    durationValue: value,
  };
}

export function calculateExtendedExpiration(params: {
  currentExpiresAt: Date | null;
  startsAt: Date;
  mode: 'duration' | 'custom_date' | 'lifetime';
  durationUnit?: unknown;
  durationValue?: unknown;
  customExpiresAt?: unknown;
  now?: Date;
}): {
  accessType: RecipientAccessType;
  expiresAt: Date | null;
  durationUnit: DurationUnit | 'custom';
  durationValue: number | null;
} {
  const now = params.now ? new Date(params.now.getTime()) : new Date();

  if (params.mode === 'lifetime') {
    return {
      accessType: 'lifetime',
      expiresAt: null,
      durationUnit: 'days',
      durationValue: null,
    };
  }

  if (params.mode === 'custom_date') {
    const expiresAt = parseValidatedDate(params.customExpiresAt, 'Custom expiration date/time');
    if (expiresAt.getTime() <= now.getTime()) {
      throw new ShareDateValidationError('Expiration date/time must be in the future.');
    }
    if (expiresAt.getTime() <= params.startsAt.getTime()) {
      throw new ShareDateValidationError('Expiration date/time must be after start date/time.');
    }
    return {
      accessType: 'custom_date',
      expiresAt,
      durationUnit: 'custom',
      durationValue: null,
    };
  }

  const { unit, value } = validateDurationInput(params.durationUnit ?? 'days', params.durationValue ?? 7);
  const base =
    params.currentExpiresAt && params.currentExpiresAt.getTime() > now.getTime()
      ? params.currentExpiresAt
      : now;

  return {
    accessType: 'duration',
    expiresAt: addDurationInIST(base, unit, value),
    durationUnit: unit,
    durationValue: value,
  };
}

export function getEffectiveRecipientStatus(
  recipient: {
    status: 'active' | 'revoked' | 'expired';
    startsAt?: Date | string | null;
    revokedAt?: Date | string | null;
    expiresAt?: Date | string | null;
  },
  now: Date = new Date()
): EffectiveRecipientStatus {
  if (recipient.status === 'revoked' || recipient.revokedAt) {
    return 'revoked';
  }

  if (recipient.expiresAt) {
    const exp = new Date(recipient.expiresAt);
    if (!isNaN(exp.getTime())) {
      const remainingMs = exp.getTime() - now.getTime();
      if (remainingMs <= 0) {
        return 'expired';
      }
      if (recipient.startsAt) {
        const start = new Date(recipient.startsAt);
        if (!isNaN(start.getTime()) && start.getTime() > now.getTime()) {
          return 'scheduled';
        }
      }
      if (recipient.status === 'active' && remainingMs <= EXPIRING_SOON_WINDOW_MS) {
        return 'expiring_soon';
      }
    }
  }

  if (recipient.status === 'active' && recipient.startsAt) {
    const start = new Date(recipient.startsAt);
    if (!isNaN(start.getTime()) && start.getTime() > now.getTime()) {
      return 'scheduled';
    }
  }

  return recipient.status === 'expired' ? 'expired' : 'active';
}
