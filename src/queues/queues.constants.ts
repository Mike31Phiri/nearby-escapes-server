export const PAYMENT_EVENTS_QUEUE = 'payment-events';
export const BOOKING_EVENTS_QUEUE = 'booking-events';
export const NOTIFICATION_EVENTS_QUEUE = 'notification-events';
export const RECEIPT_EVENTS_QUEUE = 'receipt-events';

export const PAYMENT_CALLBACK_JOB = 'payment-callback';
export const PAYMENT_SUCCEEDED_JOB = 'payment-succeeded';
export const PAYMENT_FAILED_JOB = 'payment-failed';
export const PAYMENT_LATE_JOB = 'payment-late';
export const RECEIPT_GENERATION_JOB = 'generate-receipt';
export const PACKAGE_RECEIPT_GENERATION_JOB = 'generate-package-receipt';
export const RECEIPT_READY_NOTIFICATION_JOB = 'receipt-ready-notification';
export const BOOKING_HOLD_EXPIRED_JOB = 'booking-hold-expired';
export const PACKAGE_HOLD_EXPIRED_JOB = 'package-hold-expired';
export const PACKAGE_PAYMENT_SUCCEEDED_JOB = 'package-payment-succeeded';
export const PACKAGE_PAYMENT_FAILED_JOB = 'package-payment-failed';
export const PACKAGE_PAYMENT_LATE_JOB = 'package-payment-late';
export const PACKAGE_RECEIPT_READY_JOB = 'package-receipt-ready';
export const PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB = 'package-hold-expired-notification';
export const BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB = 'booking-hold-expired-notification';

// Booking lifecycle notifications. Booking code writes only the booking tables
// and adds these jobs. The notification worker reads the booking and sends.
export const BOOKING_CREATED_NOTIFICATION_JOB = 'booking-created-notification';
export const BOOKING_CONFIRMED_NOTIFICATION_JOB = 'booking-confirmed-notification';
export const BOOKING_CANCELLED_NOTIFICATION_JOB = 'booking-cancelled-notification';
export const BOOKING_STATUS_UPDATED_NOTIFICATION_JOB = 'booking-status-updated-notification';
export const BOOKING_CHECKED_IN_NOTIFICATION_JOB = 'booking-checked-in-notification';
export const BOOKING_CHECKED_OUT_NOTIFICATION_JOB = 'booking-checked-out-notification';
