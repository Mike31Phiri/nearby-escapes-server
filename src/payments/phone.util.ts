/** Returns the 9-digit local number, or null when the number is not valid. */
export function toZambianLocalMsisdn(phone: string): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  const local = digits.startsWith('260')
    ? digits.slice(3)
    : digits.replace(/^0/, '');
  return /^\d{9}$/.test(local) ? local : null;
}
