import { GatewayCallback } from './payment-gateway.types';

const SUCCESS_VALUES = new Set([
  'SUCCESSFUL',
  'SUCCESS',
  'COMPLETED',
  'PAID',
  'TS',
  '000',
  '200',
]);

function firstString(
  sources: Array<Record<string, any> | undefined>,
  keys: string[],
): string | undefined {
  for (const source of sources) {
    if (!source) continue;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number') return String(value);
    }
  }
  return undefined;
}

/**
 * Reads the common provider callback shapes. Each gateway names the
 * transaction and the status a little differently, so the caller passes its
 * reference keys and the helper checks the usual nested objects.
 */
export function readGatewayCallback(
  payload: Record<string, any>,
  refKeys: string[],
): GatewayCallback {
  const data = (payload?.data ?? {}) as Record<string, any>;
  const nested = [
    payload,
    payload?.transaction,
    payload?.payment,
    data,
    data?.transaction,
    data?.payment,
  ];

  const providerRef = firstString(nested, refKeys);
  if (!providerRef) {
    throw new Error('Payment callback has no transaction reference');
  }

  const status = (
    firstString(nested, [
      'status',
      'transactionStatus',
      'status_code',
      'statusCode',
      'result',
    ]) || ''
  ).toUpperCase();

  return {
    providerRef,
    successful: SUCCESS_VALUES.has(status),
    method: firstString(nested, ['paymentMethod', 'paymentType', 'method']),
  };
}
