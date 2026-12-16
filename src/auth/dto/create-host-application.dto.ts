import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  IsIn,
  IsNumber,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class HostApplicationDocumentDto {
  @ApiProperty({
    enum: [
      'PACRA_REGISTRATION',
      'TPIN_CERTIFICATE',
      'OPERATING_LICENSE',
      'INSURANCE',
      'OTHER',
    ],
  })
  @IsIn([
    'PACRA_REGISTRATION',
    'TPIN_CERTIFICATE',
    'OPERATING_LICENSE',
    'INSURANCE',
    'OTHER',
  ])
  type: string;

  @ApiProperty({ example: 'Business registration certificate' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: 'pacra-certificate.pdf' })
  @IsString()
  @MaxLength(255)
  originalFileName: string;

  @ApiProperty({ example: 'host-applications/user-id/uuid.pdf' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  key: string;

  @ApiProperty({ example: 'application/pdf' })
  @IsString()
  @MaxLength(100)
  mimeType: string;

  @ApiProperty({ example: 248123 })
  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  size: number;
}

export class HostApplicationLocationDto {
  @ApiProperty({ example: 'Main lodge' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiProperty({ example: 'Plot 12, Lake Road' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  address: string;

  @ApiPropertyOptional({ example: 'Siavonga' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  district?: string;

  @ApiPropertyOptional({ example: 'Southern Province' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  province?: string;

  @ApiProperty({ example: 'Zambia', default: 'Zambia' })
  @IsString()
  @MaxLength(120)
  country: string;

  @ApiPropertyOptional({ example: -16.5382 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 28.7088 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
}

export class CreateHostApplicationDto {
  @ApiProperty({ example: 'Lakeview Guest House' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  businessName: string;

  @ApiProperty({ example: 'LIMITED_COMPANY' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  businessType: string;

  @ApiPropertyOptional({ example: 'PACRA-123456' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessRegistrationNumber?: string;

  @ApiPropertyOptional({ example: '1001234567' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxIdentificationNumber?: string;

  @ApiProperty({ example: 'Plot 12, Lake Road, Siavonga, Zambia' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  registeredAddress: string;

  @ApiPropertyOptional({ example: '+260971234567' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  contactPhone?: string;

  @ApiPropertyOptional({ example: 'Family-owned accommodation near the lake.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  businessDescription?: string;

  @ApiProperty({
    type: [HostApplicationDocumentDto],
    minItems: 1,
    maxItems: 10,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => HostApplicationDocumentDto)
  documents: HostApplicationDocumentDto[];

  @ApiProperty({
    type: [HostApplicationLocationDto],
    minItems: 1,
    maxItems: 20,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => HostApplicationLocationDto)
  locations: HostApplicationLocationDto[];
}
