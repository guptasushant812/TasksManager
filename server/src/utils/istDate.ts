import { Schema, Document } from 'mongoose';

const TIMEZONE = process.env.TIMEZONE || 'Asia/Kolkata';

export function formatToIST(dateVal?: Date | string | number | null): string | null {
  if (!dateVal) return null;
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return null;

  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const parts = formatter.formatToParts(d);
  const day = parts.find(p => p.type === 'day')?.value || '';
  const month = parts.find(p => p.type === 'month')?.value || '';
  const year = parts.find(p => p.type === 'year')?.value || '';
  const hour = parts.find(p => p.type === 'hour')?.value || '';
  const minute = parts.find(p => p.type === 'minute')?.value || '';
  const second = parts.find(p => p.type === 'second')?.value || '00';
  const dayPeriod = (parts.find(p => p.type === 'dayPeriod')?.value || 'AM').toUpperCase();

  return `${day}-${month}-${year} ${hour}:${minute}:${second} ${dayPeriod} IST`;
}

function getISTOffsetString(d: Date): string {
  const tzParts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    timeZoneName: 'longOffset',
  }).formatToParts(d);
  const raw = tzParts.find(p => p.type === 'timeZoneName')?.value || 'GMT+05:30';
  if (raw === 'GMT' || raw === 'UTC') return '+00:00';
  return raw.replace(/^GMT/, '');
}

export function getISTDateParts(dateVal?: Date | string | number | null): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
  offset: string;
} | null {
  if (!dateVal) return null;
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return null;

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(d);
  const getNum = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(p => p.type === type)?.value || '0');

  return {
    year: getNum('year'),
    month: getNum('month'),
    day: getNum('day'),
    hour: getNum('hour') % 24,
    minute: getNum('minute'),
    second: getNum('second'),
    millisecond: d.getUTCMilliseconds(),
    offset: getISTOffsetString(d),
  };
}

export function getISTDateKey(dateVal?: Date | string | number | null): string | null {
  const p = getISTDateParts(dateVal ?? new Date());
  if (!p) return null;
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function toISTISOString(dateVal?: Date | string | number | null): string | null {
  const p = getISTDateParts(dateVal);
  if (!p) return null;

  const yyyy = String(p.year).padStart(4, '0');
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  const hh = String(p.hour).padStart(2, '0');
  const min = String(p.minute).padStart(2, '0');
  const ss = String(p.second).padStart(2, '0');
  const ms = String(p.millisecond).padStart(3, '0');

  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}.${ms}${p.offset}`;
}

export function nowIST(): string {
  return formatToIST(new Date()) || '';
}

export function getISTStartOfToday(now: Date = new Date()): Date {
  const parts = getISTDateParts(now);
  if (!parts) return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yyyy = String(parts.year).padStart(4, '0');
  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return new Date(`${yyyy}-${mm}-${dd}T00:00:00.000${parts.offset}`);
}

export function isDateOverdueInIST(dateVal?: Date | string | number | null, now: Date = new Date()): boolean {
  if (!dateVal) return false;
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return false;
  return d < getISTStartOfToday(now);
}

export function applyISTTimestamps(schema: Schema, additionalDateFields: string[] = []): void {
  const schemaFields: Record<string, any> = {
    createdAtIST: { type: String, default: null },
    updatedAtIST: { type: String, default: null },
  };

  for (const field of additionalDateFields) {
    schemaFields[`${field}IST`] = { type: String, default: null };
  }

  schema.add(schemaFields);

  schema.pre('save', function (next) {
    const doc = this as Document & Record<string, any>;
    const now = new Date();

    if (doc.isNew || !doc.createdAtIST) {
      doc.createdAtIST = formatToIST(doc.createdAt || now);
    }
    doc.updatedAtIST = formatToIST(doc.updatedAt || now);

    for (const field of additionalDateFields) {
      if (doc.isModified(field) || doc[`${field}IST`] === undefined || doc[`${field}IST`] === null) {
        doc[`${field}IST`] = formatToIST(doc[field]);
      }
    }
    next();
  });

  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function (next) {
    const update = this.getUpdate() as Record<string, any> | null;
    if (!update) return next();

    const now = new Date();
    if (!update.$set) {
      update.$set = {};
    }

    update.$set.updatedAtIST = formatToIST(now);

    for (const field of additionalDateFields) {
      if (update[field] !== undefined) {
        update.$set[`${field}IST`] = formatToIST(update[field]);
      } else if (update.$set && update.$set[field] !== undefined) {
        update.$set[`${field}IST`] = formatToIST(update.$set[field]);
      }
    }

    next();
  });

  schema.pre('insertMany', function (next, docs) {
    if (!Array.isArray(docs)) return next();
    const now = new Date();
    for (const doc of docs) {
      if (!doc.createdAtIST) {
        doc.createdAtIST = formatToIST(doc.createdAt || now);
      }
      doc.updatedAtIST = formatToIST(doc.updatedAt || now);
      for (const field of additionalDateFields) {
        if (doc[field] !== undefined) {
          doc[`${field}IST`] = formatToIST(doc[field]);
        }
      }
    }
    next();
  });
}
