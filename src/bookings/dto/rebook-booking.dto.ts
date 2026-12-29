import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class RebookBookingDto {
  @ApiProperty()
  @IsString()
  paymentId: string;
}
