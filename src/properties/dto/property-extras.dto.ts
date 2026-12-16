import { IsString, IsOptional } from 'class-validator';

export class RemoveImageDto {
  @IsString()
  imageUrl: string;
}

export class AddAmenityDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  icon?: string;
}

export class AddRuleDto {
  @IsString()
  rule: string;
}
