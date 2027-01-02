export const PACKAGE_EVENTS_QUEUE = 'package-events';
export const NOTIFICATION_EVENTS_QUEUE = 'notification-events';
export const RECEIPT_EVENTS_QUEUE = 'receipt-events';

export const PAYMENT_FAILED_JOB = 'payment-failed';
export const PAYMENT_LATE_JOB = 'payment-late';
export const RECEIPT_GENERATION_JOB = 'generate-receipt';
export const PACKAGE_RECEIPT_GENERATION_JOB = 'generate-package-receipt';
export const PACKAGE_HOLD_EXPIRED_JOB = 'package-hold-expired';
export const PACKAGE_PAYMENT_FAILED_JOB = 'package-payment-failed';
export const PACKAGE_PAYMENT_LATE_JOB = 'package-payment-late';
export const PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB = 'package-hold-expired-notification';

// Payment callbacks write the payment, the booking and one outbox row in one
// transaction. The outbox publisher adds these jobs. There is no payment queue.
export const BOOKING_CONFIRMED_NOTIFICATION_JOB = 'booking-confirmed-notification';
export const PACKAGE_CONFIRMED_NOTIFICATION_JOB = 'package-confirmed-notification';
