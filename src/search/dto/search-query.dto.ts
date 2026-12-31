import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

const TYPE_ALIASES: Record<string, string> = {
  stay: 'STAY',
  stays: 'STAY',
  escape: 'ESCAPE',
  escapes: 'ESCAPE',
  experience: 'ESCAPE',
  experiences: 'ESCAPE',
  transport: 'TRANSPORT',
  transports: 'TRANSPORT',
  package: 'PACKAGE',
  packages: 'PACKAGE',
};

function normalizeType(value: unknown) {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return TYPE_ALIASES[key] ?? value.trim().toUpperCase();
}

// Fields shared by every category search.
export class BaseSearchDto {
  @ApiProperty({ description: 'Free text: title, description, city, transport route' })
  @IsNotEmpty()
  @IsString()
  q: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  partnerId?: string;

  @ApiPropertyOptional({
    description: 'Home page "where to" text for transport search',
  })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Home page dates: YYYY-MM-DD or YYYY-MM-DD,YYYY-MM-DD',
  })
  @IsOptional()
  @IsString()
  dates?: string;

  @ApiPropertyOptional({ description: 'Single date: YYYY-MM-DD' })
  @IsOptional()
  @IsString()
  date?: string;

  @ApiPropertyOptional({ description: 'Minimum price in ngwee' })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ description: 'Maximum price in ngwee' })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ description: 'Number of guests' })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  guests?: number;
}

// Search active stays. Filters: room type, guests, price, dates.
export class StaySearchDto extends BaseSearchDto {
  @ApiPropertyOptional({ description: 'Room type name for stays' })
  @IsOptional()
  @IsString()
  roomType?: string;

  @ApiPropertyOptional({ description: 'Room type ids for stays', type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roomTypeIds?: string[];
}

// Search active escapes. Filters: guests, price, dates.
export class EscapeSearchDto extends BaseSearchDto {}

// Search active transport. Filters: route, type, vehicle type, seats, price, dates.
export class TransportSearchDto extends BaseSearchDto {
  @ApiPropertyOptional({ description: 'Transport type name or id' })
  @IsOptional()
  @IsString()
  transportType?: string;

  @ApiPropertyOptional({ description: 'Vehicle type name or id' })
  @IsOptional()
  @IsString()
  vehicleType?: string;

  @ApiPropertyOptional({ description: 'Transport origin name' })
  @IsOptional()
  @IsString()
  origin?: string;

  @ApiPropertyOptional({ description: 'Transport destination name' })
  @IsOptional()
  @IsString()
  destination?: string;
}

// Search published packages. Filters: price, guests, dates.
export class PackageSearchDto extends BaseSearchDto {}

export class SearchQueryDto extends BaseSearchDto {
  @ApiProperty({
    description: 'Active category: STAY, ESCAPE, TRANSPORT or PACKAGE',
    enum: ['STAY', 'ESCAPE', 'TRANSPORT', 'PACKAGE'],
  })
  @Transform(({ value }) => normalizeType(value))
  @IsNotEmpty()
  @IsIn(['STAY', 'ESCAPE', 'TRANSPORT', 'PACKAGE'])
  type: string;

  @ApiPropertyOptional({ description: 'Room type name for stays' })
  @IsOptional()
  @IsString()
  roomType?: string;

  @ApiPropertyOptional({ description: 'Room type ids for stays', type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roomTypeIds?: string[];

  @ApiPropertyOptional({ description: 'Transport type name or id' })
  @IsOptional()
  @IsString()
  transportType?: string;

  @ApiPropertyOptional({ description: 'Vehicle type name or id' })
  @IsOptional()
  @IsString()
  vehicleType?: string;

  @ApiPropertyOptional({ description: 'Transport origin name' })
  @IsOptional()
  @IsString()
  origin?: string;

  @ApiPropertyOptional({ description: 'Transport destination name' })
  @IsOptional()
  @IsString()
  destination?: string;
}
