export const PAYMENT_EVENTS_QUEUE = 'payment-events';
export const PACKAGE_EVENTS_QUEUE = 'package-events';
export const NOTIFICATION_EVENTS_QUEUE = 'notification-events';
export const RECEIPT_EVENTS_QUEUE = 'receipt-events';
export const EMAIL_EVENTS_QUEUE = 'email-events';

export const PAYMENT_CALLBACK_JOB = 'payment-callback';
export const PAYMENT_FAILED_JOB = 'payment-failed';
export const PAYMENT_LATE_JOB = 'payment-late';
export const RECEIPT_GENERATION_JOB = 'generate-receipt';
export const PACKAGE_RECEIPT_GENERATION_JOB = 'generate-package-receipt';
// The receipt worker sends this to the email worker. The guest is the only
// recipient.
export const SEND_RECEIPT_EMAIL_JOB = 'send-receipt-email';
export const PACKAGE_HOLD_EXPIRED_JOB = 'package-hold-expired';
export const PACKAGE_PAYMENT_FAILED_JOB = 'package-payment-failed';
export const PACKAGE_PAYMENT_LATE_JOB = 'package-payment-late';
export const PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB = 'package-hold-expired-notification';

// Package payment paid -> the package worker confirms the package booking.
// Booking payment paid goes through the outbox event `booking.status.Paid`.
export const PACKAGE_CONFIRM_PAID_JOB = 'package-confirm-paid';

// The outbox publisher adds this job after a booking is paid.
export const BOOKING_CONFIRMED_NOTIFICATION_JOB = 'booking-confirmed-notification';
export const PACKAGE_CONFIRMED_NOTIFICATION_JOB = 'package-confirmed-notification';
