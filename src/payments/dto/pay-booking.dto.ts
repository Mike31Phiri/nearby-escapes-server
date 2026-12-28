import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * Small payment body. The booking already holds the listing, dates and
 * amount. For mobile money the guest sends the phone or account. For a
 * gateway they send only the provider, then finish on the gateway page.
 */
export class PayBookingDto {
  @IsOptional()
  @IsString()
  bookingId?: string;

  @IsOptional()
  @IsString()
  bookingRef?: string;

  @IsString()
  @IsNotEmpty()
  provider: string; // dpo | airtel | mtn | eskrow

  @IsOptional()
  @IsString()
  paymentMethod?: string; // mobile_money | card | bank

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerEmail?: string;

  @IsOptional()
  @IsString()
  callbackUrl?: string;
}
