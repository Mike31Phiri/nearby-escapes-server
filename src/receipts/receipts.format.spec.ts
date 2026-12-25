import {
  formatAmount,
  formatDateShort,
  formatLongDate,
  formatNights,
  formatPaymentMethod,
  formatPaymentStatus,
  formatStayRange,
  nightsBetween,
} from './receipts.format';

describe('receipt formatting', () => {
  it('formats ngwee amounts with the currency prefix', () => {
    expect(formatAmount(450000)).toBe('K4,500.00');
    expect(formatAmount(299, 'ZMW')).toBe('K2.99');
    expect(formatAmount(1000, 'USD')).toBe('USD 10.00');
    expect(formatAmount(Number.NaN)).toBe('K0.00');
  });

  it('formats payment status and method for people', () => {
    expect(formatPaymentStatus('PAID_IN_FULL')).toBe('Paid in full');
    expect(formatPaymentStatus('PARTIAL')).toBe('Part paid');
    expect(formatPaymentStatus('unpaid')).toBe('Unpaid');
    expect(formatPaymentMethod('MOBILE_MONEY')).toBe('Mobile money');
    expect(formatPaymentMethod('Visa card')).toBe('Card');
    expect(formatPaymentMethod(null)).toBe('Online payment');
  });

  it('counts nights and formats their label', () => {
    expect(
      nightsBetween('2026-12-28T10:00:00.000Z', '2026-12-31T10:00:00.000Z'),
    ).toBe(3);
    expect(
      nightsBetween('2026-12-31T10:00:00.000Z', '2026-12-28T10:00:00.000Z'),
    ).toBeNull();
    expect(nightsBetween(null, null)).toBeNull();
    expect(formatNights(1)).toBe('1 night');
    expect(formatNights(3)).toBe('3 nights');
    expect(formatNights(0)).toBe('');
  });

  it('formats dates in the Lusaka time zone', () => {
    expect(formatLongDate('2026-12-28T10:00:00.000Z')).toBe('28 December 2026');
    expect(formatDateShort('2026-12-28T10:00:00.000Z')).toBe('28 Dec 2026');
    expect(formatLongDate(null)).toBe('');
  });

  it('formats a stay range', () => {
    expect(
      formatStayRange('2026-12-28T10:00:00.000Z', '2026-12-31T10:00:00.000Z'),
    ).toBe('28–31 Dec 2026');
    expect(
      formatStayRange('2026-12-28T10:00:00.000Z', '2027-01-03T10:00:00.000Z'),
    ).toBe('28 Dec 2026 – 3 Jan 2027');
    expect(formatStayRange(null, null)).toBe('');
  });
});
