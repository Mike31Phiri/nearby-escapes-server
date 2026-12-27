import { IsString, IsOptional, IsInt, Min, IsDateString, IsIn, IsBoolean } from 'class-validator';

export class CreateBookingDto {
  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  listingId?: string; // backwards compatibility

  @IsOptional()
  @IsString()
  stayId?: string;

  @IsOptional()
  @IsString()
  experienceId?: string;

  @IsOptional()
  @IsString()
  experienceSlotId?: string;

  @IsOptional()
  @IsString()
  transportId?: string;

  @IsOptional()
  @IsString()
  @IsIn(['stay', 'experience', 'transport'])
  listingType?: string;

  // For stays
  @IsOptional()
  @IsDateString({ strict: true })
  checkIn?: string;

  // For stays
  @IsOptional()
  @IsDateString({ strict: true })
  checkOut?: string;

  // For experiences / transport
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsInt()
  @Min(1)
  guests: number;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  @IsOptional()
  @IsString()
  customerEmail?: string;

  @IsOptional()
  @IsString()
  specialRequests?: string;

  @IsOptional()
  @IsBoolean()
  simulatePayment?: boolean;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  // One key per checkout attempt. A retry with the same key returns the same
  // booking and never takes inventory twice.
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}
