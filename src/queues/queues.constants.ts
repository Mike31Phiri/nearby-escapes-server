export const PAYMENT_EVENTS_QUEUE = 'payment-events';
export const PACKAGE_EVENTS_QUEUE = 'package-events';
export const BOOKING_EVENTS_QUEUE = 'booking-events';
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
export const BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB = 'booking-hold-expired-notification';
// Delayed job on the booking queue. It fires after the 10-minute hold.
export const BOOKING_HOLD_EXPIRED_JOB = 'booking-hold-expired';

// Package payment paid -> the package worker confirms the package booking.
// Booking payment paid goes through the outbox event `booking.status.Paid`.
export const PACKAGE_CONFIRM_PAID_JOB = 'package-confirm-paid';

// Booking lifecycle notifications. Booking code writes only the booking tables
// and adds these jobs. The notification worker reads the booking and sends.
export const BOOKING_CREATED_NOTIFICATION_JOB = 'booking-created-notification';
export const BOOKING_CONFIRMED_NOTIFICATION_JOB = 'booking-confirmed-notification';
export const BOOKING_CANCELLED_NOTIFICATION_JOB = 'booking-cancelled-notification';
export const BOOKING_STATUS_UPDATED_NOTIFICATION_JOB = 'booking-status-updated-notification';
export const BOOKING_CHECKED_IN_NOTIFICATION_JOB = 'booking-checked-in-notification';
export const BOOKING_CHECKED_OUT_NOTIFICATION_JOB = 'booking-checked-out-notification';
export const PACKAGE_CONFIRMED_NOTIFICATION_JOB = 'package-confirmed-notification';
