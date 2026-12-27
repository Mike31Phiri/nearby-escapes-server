import { IsISO8601, IsOptional, IsString } from 'class-validator';

/** Details a guest may change while the 10-minute hold is still open. */
export class UpdateBookingDetailsDto {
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

  /** The `updatedAt` the guest read. Stops a stale PATCH from overwriting. */
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}
