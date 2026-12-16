import { IsString, IsOptional, IsInt, Min, IsBoolean, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CreatePropertyPolicyDto } from './property-policy.dto';
import { TripType } from '@prisma/client';
import { IsEnum } from 'class-validator';


export class CreateTransportDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  vehicleType?: string; // "Bus", "Minibus", "4x4", "Boat"

  @IsOptional()
  @IsString()
  rentalType?: string;

  @IsOptional()
  @IsString()
  routeType?: string;

  @IsOptional()
  @IsEnum(TripType)
  tripType?: TripType;

  @IsOptional()
  @IsString()
  returnFrom?: string;

  @IsOptional()
  @IsString()
  returnTo?: string;

  @IsOptional()
  @IsString()
  departureTime?: string;

  @IsOptional()
  @IsString()
  returnTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  rate?: number; // Ngwee

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePropertyPolicyDto)
  policies?: CreatePropertyPolicyDto[];

  @IsOptional()
  @IsArray()
  tags?: any[];

  @IsOptional()
  @IsArray()
  recommendations?: any[];
}

export class UpdateTransportDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  vehicleType?: string;

  @IsOptional()
  @IsString()
  rentalType?: string;

  @IsOptional()
  @IsString()
  routeType?: string;

  @IsOptional()
  @IsEnum(TripType)
  tripType?: TripType;

  @IsOptional()
  @IsString()
  returnFrom?: string;

  @IsOptional()
  @IsString()
  returnTo?: string;

  @IsOptional()
  @IsString()
  departureTime?: string;

  @IsOptional()
  @IsString()
  returnTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  rate?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

}
