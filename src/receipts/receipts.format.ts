const TIME_ZONE = 'Africa/Lusaka';

export function toDate(value?: Date | string | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatShortDate(
  value?: Date | string | null,
): { day: string; year: string; full: string } | null {
  const date = toDate(value);
  if (!date) return null;
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date);
  const year = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
  }).format(date);
  return { day, year, full: `${day} ${year}` };
}

export function formatDateTime(value?: Date | string | null): string {
  const date = toDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatAmountNumber(amountNgwee: number): string {
  const value = Number(amountNgwee);
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return (safe / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function currencyPrefix(currency?: string | null): string {
  const code = (currency || 'ZMW').toUpperCase();
  return code === 'ZMW' ? 'K' : `${code} `;
}

export function formatAmount(
  amountNgwee: number,
  currency?: string | null,
): string {
  return `${currencyPrefix(currency)}${formatAmountNumber(amountNgwee)}`;
}

export function formatPaymentStatus(status?: string | null): string {
  switch ((status || '').toUpperCase()) {
    case 'PAID_IN_FULL':
      return 'Paid in full';
    case 'PAID':
      return 'Paid';
    case 'PARTIAL':
      return 'Part paid';
    case 'UNPAID':
      return 'Unpaid';
    default: {
      const raw = (status || '').replace(/_/g, ' ').toLowerCase();
      return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Paid';
    }
  }
}

export function formatPaymentMethod(method?: string | null): string {
  const raw = (method || '').trim();
  if (!raw) return 'Online payment';
  const upper = raw.toUpperCase();
  if (upper.includes('MOBILE')) return 'Mobile money';
  if (
    upper.includes('CARD') ||
    upper.includes('VISA') ||
    upper.includes('MASTER')
  ) {
    return 'Card';
  }
  if (upper.includes('BANK')) return 'Bank transfer';
  if (upper.includes('CASH')) return 'Cash';
  const words = raw.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatNights(nights?: number | null): string {
  if (!nights || nights < 1) return '';
  return nights === 1 ? '1 night' : `${nights} nights`;
}

export function nightsBetween(
  checkIn?: Date | string | null,
  checkOut?: Date | string | null,
): number | null {
  const start = toDate(checkIn);
  const end = toDate(checkOut);
  if (!start || !end) return null;
  const nights = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return nights > 0 ? nights : null;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function firstName(name?: string | null): string {
  return (name || 'Guest').trim().split(/\s+/)[0] || 'Guest';
}

function tzParts(date: Date): { day: number; month: number; year: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value || 0);
  return { day: get('day'), month: get('month'), year: get('year') };
}

/** Example: 28 December 2026 */
export function formatLongDate(value?: Date | string | null): string {
  const date = toDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** Example: 25 Dec 2026 */
export function formatDateShort(value?: Date | string | null): string {
  const date = toDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/** Example: 28–31 Dec 2026 */
export function formatStayRange(
  checkIn?: Date | string | null,
  checkOut?: Date | string | null,
): string {
  const start = toDate(checkIn);
  const end = toDate(checkOut);
  if (!start && !end) return '';
  const monthShort = (month: number) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' }).format(
      new Date(Date.UTC(2026, month - 1, 1)),
    );
  if (!start && end) {
    const p = tzParts(end);
    return `${p.day} ${monthShort(p.month)} ${p.year}`;
  }
  const a = tzParts(start!);
  if (!end) return `${a.day} ${monthShort(a.month)} ${a.year}`;
  const b = tzParts(end);
  if (a.year === b.year && a.month === b.month) {
    return `${a.day}–${b.day} ${monthShort(a.month)} ${a.year}`;
  }
  if (a.year === b.year) {
    return `${a.day} ${monthShort(a.month)} – ${b.day} ${monthShort(b.month)} ${a.year}`;
  }
  return `${a.day} ${monthShort(a.month)} ${a.year} – ${b.day} ${monthShort(b.month)} ${b.year}`;
}
