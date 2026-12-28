export type GatewayName = 'DPO' | 'AIRTEL' | 'MTN' | 'ESKROW';

export interface GatewayCustomer {
  name: string;
  phone: string;
  email?: string;
}

export interface GatewayChargeRequest {
  bookingRef: string;
  amount: number; // ngwee
  currency: string;
  customer: GatewayCustomer;
  callbackUrl: string;
}

export interface GatewayChargeResult {
  providerRef: string;
  paymentUrl?: string;
  message: string;
}

/**
 * A gateway starts the payment on its own side. Our server sends the request
 * and returns the gateway response. The gateway then sends the result to the
 * callback or webhook path.
 */
export interface GatewayCallback {
  providerRef: string;
  successful: boolean;
  method?: string;
}

export interface PaymentGateway {
  readonly name: GatewayName;
  initiate(request: GatewayChargeRequest): Promise<GatewayChargeResult>;
  /** Reads the provider callback or webhook body. */
  parseCallback(payload: Record<string, any>): GatewayCallback;
}
