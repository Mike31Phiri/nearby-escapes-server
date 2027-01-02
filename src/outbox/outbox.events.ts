/** A booking became PAID. */
export const BOOKING_PAID_EVENT = 'booking.status.Paid';
/** A booking payment failed. */
export const PAYMENT_FAILED_EVENT = 'payment.status.Failed';
/** A booking payment arrived after its hold closed. */
export const PAYMENT_LATE_EVENT = 'payment.status.Late';
/** An admin refunded a late booking payment. */
export const PAYMENT_REFUNDED_EVENT = 'payment.status.Refunded';
/** A package booking became PAID. */
export const PACKAGE_PAID_EVENT = 'packageBooking.status.Paid';
/** A package payment failed. */
export const PACKAGE_PAYMENT_FAILED_EVENT = 'payment.status.PackageFailed';
/** A package payment arrived after its hold closed. */
export const PACKAGE_PAYMENT_LATE_EVENT = 'payment.status.PackageLate';
