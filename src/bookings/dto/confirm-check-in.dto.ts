import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsObject, IsString, MinLength } from 'class-validator';

export class ConfirmCheckInDto {
  @ApiProperty({ description: 'Invoice number/code printed on the paid check-in invoice' })
  @IsString()
  @MinLength(1)
  invoiceNumber: string;

  @ApiProperty({ example: 'MOBILE_MONEY', description: 'Host payout method handled by the payment gateway' })
  @IsString()
  @MinLength(1)
  payoutMethod: string;

  @ApiProperty({
    type: Object,
    example: { provider: 'AIRTEL', phoneNumber: '+260971234567', accountName: 'Host Name' },
    description: 'Payout destination details required by the selected gateway method',
  })
  @IsObject()
  @IsNotEmpty()
  payoutDestination: Record<string, unknown>;
}
