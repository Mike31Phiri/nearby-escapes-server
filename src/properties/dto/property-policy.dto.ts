import {
  IsString,
  IsOptional,
  IsInt,
  IsEnum,
  IsArray,
  ValidateNested,
  Min,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum PropertyPolicyCategoryEnum {
  CANCELLATION = 'CANCELLATION',
  CHECK_IN = 'CHECK_IN',
  CHECK_OUT = 'CHECK_OUT',
  HOUSE_RULES = 'HOUSE_RULES',
  SAFETY = 'SAFETY',
  PET_POLICY = 'PET_POLICY',
  CHILD_POLICY = 'CHILD_POLICY',
  NOISE_POLICY = 'NOISE_POLICY',
  SMOKING_POLICY = 'SMOKING_POLICY',
  REFUND = 'REFUND',
  DAMAGE = 'DAMAGE',
  NO_SHOW = 'NO_SHOW',
  OTHER = 'OTHER',
}

export class CreatePropertyPolicyDto {
  @ApiProperty({ enum: PropertyPolicyCategoryEnum, example: 'HOUSE_RULES' })
  @IsEnum(PropertyPolicyCategoryEnum)
  category: PropertyPolicyCategoryEnum;

  @ApiProperty({ example: 'No smoking indoors' })
  @IsString()
  @MaxLength(120)
  title: string;

  @ApiProperty({ example: 'Smoking is strictly not permitted inside any of the rooms or chalets.' })
  @IsString()
  body: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdatePropertyPolicyDto {
  @ApiPropertyOptional({ enum: PropertyPolicyCategoryEnum })
  @IsOptional()
  @IsEnum(PropertyPolicyCategoryEnum)
  category?: PropertyPolicyCategoryEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  body?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/**
 * Used when the host sends a full replacement of all policies for a unit
 * (PUT semantics — replaces the whole set in one shot).
 */
export class SetPropertyPoliciesDto {
  @ApiProperty({ type: [CreatePropertyPolicyDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePropertyPolicyDto)
  policies: CreatePropertyPolicyDto[];
}
