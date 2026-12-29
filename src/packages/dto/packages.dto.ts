import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Min,
  ValidateNested,
} from 'class-validator';
import { PackageInclusionType } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PackageInclusionInputDto {
  @ApiProperty()
  @IsString()
  propertyId: string;

  @ApiProperty({ enum: PackageInclusionType })
  @IsEnum(PackageInclusionType)
  type: PackageInclusionType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  stayId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  experienceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  experienceSlotId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  transportId?: string;

  @ApiProperty({ example: 'Guided river safari' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ example: 'A morning safari with a local guide.' })
  @IsOptional()
  @IsString()
  details?: string;

  @ApiProperty({ minimum: 0, default: 0 })
  @IsInt()
  @Min(0)
  dayOffset: number;

  @ApiPropertyOptional({ minimum: 1, description: 'Required for stay inclusions' })
  @IsOptional()
  @IsInt()
  @Min(1)
  nights?: number;

  @ApiPropertyOptional({ minimum: 1, default: 1, description: 'Number of stay inventory units held per package booking' })
  @IsOptional()
  @IsInt()
  @Min(1)
  units?: number;

  @ApiPropertyOptional({ minimum: 1, description: 'Maximum guests accommodated by each included stay unit' })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxGuestsPerUnit?: number;

  @ApiProperty({ minimum: 0, description: 'Gross payout allocation per guest, in Ngwee' })
  @IsInt()
  @Min(0)
  hostPayoutPerGuestNgwee: number;
}

export class CreatePackageDto {
  @ApiProperty()
  @IsString()
  listingId: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty()
  @IsString()
  description: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  overview?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl()
  imageUrl?: string;

  @ApiProperty({ example: 180000, description: 'Package price per guest in Ngwee' })
  @IsInt()
  @Min(0)
  pricePerGuestNgwee: number;

  @ApiPropertyOptional({ example: 'ZMW' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ type: [PackageInclusionInputDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => PackageInclusionInputDto)
  inclusions: PackageInclusionInputDto[];
}

export class UpdatePackageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  listingId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  overview?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl()
  imageUrl?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  pricePerGuestNgwee?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ type: [PackageInclusionInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => PackageInclusionInputDto)
  inclusions?: PackageInclusionInputDto[];
}

export class BookPackageDto {
  @ApiProperty({ example: '2027-02-10' })
  @IsString()
  startDate: string;

  @ApiProperty({ example: 10, minimum: 1 })
  @IsInt()
  @Min(1)
  guests: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerEmail?: string;
}
