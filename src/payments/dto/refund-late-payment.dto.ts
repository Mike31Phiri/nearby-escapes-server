import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class RefundLatePaymentDto {
  @ApiPropertyOptional({
    description: 'Optional reason shown to the guest in the refund notice',
    example: 'The booking hold expired before the payment arrived.',
  })
  @IsOptional()
  @IsString()
  reason?: string;
}
