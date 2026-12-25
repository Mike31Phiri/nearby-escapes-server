export interface ReceiptCompany {
  name: string;
  address: string;
  email: string;
  phone: string;
  tpin: string;
}

export interface ReceiptPaymentInfo {
  status: string;
  method: string | null;
  transactionId: string | null;
  paidAt: string | null;
  balanceDue: number;
}

/** Payload accepted by the receipt generation service. Amounts are in Ngwee. */
export interface ReceiptPayload {
  receiptNo: string;
  bookingRef: string;
  amount: number;
  currency: string;
  amountUnit: 'ngwee';
  payment: ReceiptPaymentInfo;
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  guests: number;
  propertyName: string;
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
  serviceDate: string | null;
  company: ReceiptCompany;
}

export const RECEIPT_COMPANY: ReceiptCompany = {
  name: 'Nearby Escapes Ltd',
  address: 'Lusaka, Zambia',
  email: 'support@nearbyescapes.com',
  phone: '+260987654321',
  tpin: '00000000',
};

export interface GeneratedReceipt {
  receiptNo: string;
  bookingRef: string;
  filename: string;
  html: string;
  pdf: Buffer;
}
