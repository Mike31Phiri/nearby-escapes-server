/**
 * Small pricing helpers shared by the catalogue quote and the booking flow.
 * All money values are integer ngwee.
 */

export type RateRule = {
  id?: string;
  inventoryId?: string | null;
  minGuests: number;
  maxGuests: number;
  baseRate: number;
  qualifyingPeople?: number | null;
  discountRate?: number | null;
  isPercent?: boolean | null;
};

/**
 * Finds the rate row for this guest count. A row for the exact inventory
 * row (date or trip) wins over a general row.
 */
export function pickRateRule(
  rules: RateRule[],
  guests: number,
  inventoryId?: string | null,
): RateRule | undefined {
  const matching = rules.filter(
    (rule) => guests >= rule.minGuests && guests <= rule.maxGuests,
  );
  const exact = inventoryId
    ? matching.find((rule) => rule.inventoryId === inventoryId)
    : undefined;
  if (exact) return exact;
  return (
    matching.find((rule) => !rule.inventoryId) ??
    // A date-specific rule still applies when the caller has no inventory id.
    matching.find((rule) => rule.inventoryId)
  );
}

/**
 * Applies the group discount to a base rate. With isPercent the discount is
 * whole percent. Otherwise it is a fixed amount in ngwee.
 */
export function applyDiscount(baseRate: number, rule: RateRule | undefined, guests: number): number {
  if (!rule) return baseRate;
  if (rule.qualifyingPeople == null || guests < rule.qualifyingPeople) {
    return baseRate;
  }
  const discount = rule.discountRate ?? 0;
  if (discount <= 0) return baseRate;
  const off =
    rule.isPercent === false
      ? discount
      : Math.round((baseRate * discount) / 100);
  return Math.max(0, baseRate - off);
}

/** Lists each night date (YYYY-MM-DD) from checkIn up to but not including checkOut. */
export function stayNights(checkIn: string, checkOut: string): string[] {
  const start = new Date(`${checkIn}T00:00:00.000Z`);
  const end = new Date(`${checkOut}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
    return [];
  }
  const dates: string[] = [];
  for (
    let cursor = start;
    cursor < end;
    cursor = new Date(cursor.getTime() + 86400000)
  ) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
}
