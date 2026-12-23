import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

function parseJsonField(value: unknown) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export const HOST_APPLICATION_DOCUMENT_TYPES = [
  'PACRA_REGISTRATION',
  'TPIN_CERTIFICATE',
  'OPERATING_LICENSE',
  'INSURANCE',
  'OTHER',
] as const;

export class HostApplicationLocationDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty()
  @IsString()
  address: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  province?: string;

  @ApiPropertyOptional({ default: 'Zambia' })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiProperty({ minimum: -90, maximum: 90 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiProperty({ minimum: -180, maximum: 180 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
}

export class CreateHostApplicationDto {
  @ApiProperty({ example: 'Lusaka Lakeside Retreats' })
  @IsString()
  businessName: string;

  @ApiProperty({ example: 'Accommodation' })
  @IsString()
  businessType: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  businessRegistrationNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxIdentificationNumber?: string;

  @ApiProperty()
  @IsString()
  registeredAddress: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contactPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  businessDescription?: string;

  @ApiPropertyOptional({ type: [HostApplicationLocationDto] })
  @Transform(({ value }) => parseJsonField(value))
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @Type(() => HostApplicationLocationDto)
  @ValidateNested({ each: true })
  locations?: HostApplicationLocationDto[];

  @ApiPropertyOptional({ enum: HOST_APPLICATION_DOCUMENT_TYPES, isArray: true, description: 'One document type for each uploaded file in the documents field.' })
  @Transform(({ value }) => parseJsonField(value))
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(HOST_APPLICATION_DOCUMENT_TYPES, { each: true })
  documentTypes?: string[];
}

export class ReviewHostApplicationDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsString()
  @IsIn(['APPROVED', 'REJECTED'])
  status: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reviewNotes?: string;
}

export class UpdateHostApplicationDto extends PartialType(
  OmitType(CreateHostApplicationDto, ['documentTypes'] as const),
) {}
