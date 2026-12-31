import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

// ?amenities=wifi and ?amenities=wifi&amenities=pool both become an array
const ToArray = () => Transform(({ value }) => [value].flat());

// Shared by every category
export class BaseSearchDto {
  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(100)
  q?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString()
  city?: string;

  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  minPrice?: number;

  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ enum: ['newest', 'price_asc', 'price_desc'] })
  @IsOptional() @IsIn(['newest', 'price_asc', 'price_desc'])
  sort?: 'newest' | 'price_asc' | 'price_desc' = 'newest';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  limit?: number = 20;
}

export class StaySearchDto extends BaseSearchDto {
  @ApiPropertyOptional()
  @IsOptional() @IsString()
  roomType?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsDateString()
  checkIn?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsDateString()
  checkOut?: string;

  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  guests?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @ToArray() @IsString({ each: true })
  amenities?: string[];
}

export class ExperienceSearchDto extends BaseSearchDto {
  @ApiPropertyOptional()
  @IsOptional() @IsString()
  experienceType?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsDateString()
  date?: string;

  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  guests?: number;
}

export class TransportSearchDto extends BaseSearchDto {
  @ApiPropertyOptional()
  @IsOptional() @IsString()
  transportType?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString()
  vehicleType?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsDateString()
  date?: string;

  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  passengers?: number;
}

export class PackageSearchDto extends BaseSearchDto {
  @ApiPropertyOptional()
  @IsOptional() @IsDateString()
  startDate?: string;

  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  guests?: number;
}