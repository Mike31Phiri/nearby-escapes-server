import { IsString, IsOptional, IsEnum, IsBoolean, IsInt, IsNumber, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import { PropertyStatus } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpdatePropertyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({ minimum: -90, maximum: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ minimum: -180, maximum: 180 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ enum: PropertyStatus })
  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: PropertyStatus;

  @ApiPropertyOptional({ description: 'Mark whether this listing is a draft' })
  @IsOptional()
  @IsBoolean()
  isDraft?: boolean;

  @ApiPropertyOptional({ description: 'Wizard step saved at' })
  @IsOptional()
  @IsInt()
  @Min(1)
  draftStep?: number;

  @ApiPropertyOptional({ description: 'JSON draft data' })
  @IsOptional()
  draftData?: any;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  currency?: string;

}

export class UpdatePropertyPricingDto {
  @ApiPropertyOptional({ description: 'New price per unit in Ngwee (e.g. 4500000 = ZMW 4,500.00)', example: 4500000 })
  @IsInt()
  @Min(0)
  pricePerUnitNgwee: number;

  @ApiPropertyOptional({ enum: ['ZMW', 'USD'], example: 'ZMW' })
  @IsOptional()
  @IsString()
  currency?: 'ZMW' | 'USD';
}

export class UpdatePropertyPricingResponseDto {
  @ApiProperty({ example: 'uuid-prop-1' })
  propertyId: string;

  @ApiProperty({ example: 'Mukuni Chalet' })
  propertyName: string;

  @ApiProperty({ example: 4500000 })
  pricePerUnitNgwee: number;

  @ApiProperty({ example: 'ZMW' })
  currency: string;

  @ApiProperty({ description: 'Confirms that historical past bookings remain unchanged', example: true })
  historicalBookingsPreserved: boolean;

  @ApiProperty({ example: '2026-09-30T18:30:00.000Z' })
  updatedAt: string;
}

