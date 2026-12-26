import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class CancelBookingDto {
  @ApiPropertyOptional({
    description: 'Optional cancellation reason',
    example: 'Unforeseen maintenance emergency',
  })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class CancelBookingResponseDto {
  @ApiProperty({ example: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d' })
  bookingId: string;

  @ApiProperty({ example: 'NE-2026-8945' })
  bookingRef: string;

  @ApiProperty({ example: 'cancelled' })
  status: 'cancelled';

  @ApiProperty({
    description: 'Who cancelled the booking, taken from the signed-in user',
    enum: ['guest', 'host', 'admin'],
    example: 'guest',
  })
  cancelledBy: 'guest' | 'host' | 'admin';

  @ApiProperty({
    description: 'Indicates whether the booked inventory/calendar slots were reopened',
    example: true,
  })
  inventoryReopened: boolean;

  @ApiProperty({ example: true })
  refundEligible: boolean;

  @ApiProperty({ description: 'Refund amount to the guest in Ngwee', example: 250000 })
  refundAmount: number;

  @ApiProperty({
    description: 'Same refund amount in Ngwee, kept for older clients',
    example: 250000,
  })
  refundAmountNgwee: number;

  @ApiProperty({ description: 'Host penalty fee if applicable in Ngwee', example: 0 })
  penaltyFeeNgwee: number;

  @ApiProperty({
    description: 'Cancellation policy used (full-refund when a host or admin cancels)',
    example: 'moderate',
  })
  policy: string;

  @ApiProperty({ example: '2026-09-30T15:30:00.000Z' })
  cancellationDate: string;

  @ApiProperty({ example: 'Refund of ZMW 2500.00 processed. Amount will reflect in 5-7 business days.' })
  message: string;
}
