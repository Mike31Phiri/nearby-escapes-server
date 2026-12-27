import { IsNotEmpty, IsString } from 'class-validator';
import { CreateTokenDto } from './create-token.dto';

export class InitiatePaymentDto extends CreateTokenDto {
  @IsString()
  @IsNotEmpty()
  provider: string; // dpo | airtel | mtn | eskrow
}
