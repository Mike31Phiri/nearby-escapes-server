import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export const LISTING_TYPES = ['STAY', 'ESCAPE', 'TRANSPORT'] as const;
export const LISTING_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED'] as const;

export class CreateRoomTypeDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsInt()
  @Min(1)
  maxGuests: number;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsInt()
  @Min(0)
  baseRate: number;
}

export class UpdateRoomTypeDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxGuests?: number;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  baseRate?: number;
}

export class CreateSlotDto {
  @IsString()
  @IsNotEmpty()
  startTime: string;

  @IsString()
  @IsNotEmpty()
  endTime: string;

  @IsInt()
  @Min(1)
  maxSpots: number;
}

export class UpdateSlotDto {
  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxSpots?: number;
}

export class CreateTransportDetailsDto {
  @IsOptional()
  @IsString()
  transportTypeId?: string;

  @IsOptional()
  @IsString()
  transportTypeName?: string;

  @IsOptional()
  @IsString()
  vehicleTypeId?: string;

  @IsOptional()
  @IsString()
  vehicleTypeName?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  seatCapacity?: number;

  @IsString()
  @IsNotEmpty()
  originName: string;

  @IsString()
  @IsNotEmpty()
  destinationName: string;
}

export class CreateListingDto {
  @IsIn(LISTING_TYPES)
  type: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsNotEmpty()
  city: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsIn(LISTING_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  partnerId?: string;

  @IsOptional()
  @IsString()
  businessName?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRoomTypeDto)
  roomTypes?: CreateRoomTypeDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSlotDto)
  slots?: CreateSlotDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateTransportDetailsDto)
  transport?: CreateTransportDetailsDto;
}

export class UpdateListingDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  originName?: string;

  @IsOptional()
  @IsString()
  destinationName?: string;
}

export class UpdateListingStatusDto {
  @IsIn(LISTING_STATUSES)
  status: string;
}

export class CreateStayRateTypeDto {
  @IsString()
  roomTypeId: string;

  @IsOptional()
  @IsString()
  inventoryId?: string;

  @IsInt()
  @Min(1)
  minGuests: number;

  @IsInt()
  @Min(1)
  maxGuests: number;

  @IsInt()
  @Min(0)
  baseRate: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  qualifyingPeople?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountRate?: number;

  @IsOptional()
  @IsBoolean()
  isPercent?: boolean;
}

export class CreateEscapeRateTypeDto {
  @IsString()
  slotId: string;

  @IsOptional()
  @IsString()
  inventoryId?: string;

  @IsInt()
  @Min(1)
  minGuests: number;

  @IsInt()
  @Min(1)
  maxGuests: number;

  @IsInt()
  @Min(0)
  baseRate: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  qualifyingPeople?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountRate?: number;

  @IsOptional()
  @IsBoolean()
  isPercent?: boolean;
}

export class CreateTransportRateTypeDto {
  @IsOptional()
  @IsString()
  inventoryId?: string;

  @IsInt()
  @Min(1)
  minGuests: number;

  @IsInt()
  @Min(1)
  maxGuests: number;

  @IsInt()
  @Min(0)
  baseRate: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  qualifyingPeople?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountRate?: number;

  @IsOptional()
  @IsBoolean()
  isPercent?: boolean;
}

export class UpdateRateTypeDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  minGuests?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxGuests?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  baseRate?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  qualifyingPeople?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountRate?: number;

  @IsOptional()
  @IsBoolean()
  isPercent?: boolean;
}

export class CreateTransportTypeDto {
  @IsString()
  @IsNotEmpty()
  name: string;
}

export class CreateVehicleTypeDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsInt()
  @Min(1)
  seatCapacity: number;
}

export class UpdateTransportDetailsDto {
  @IsOptional()
  @IsString()
  transportTypeId?: string;

  @IsOptional()
  @IsString()
  transportTypeName?: string;

  @IsOptional()
  @IsString()
  vehicleTypeId?: string;

  @IsOptional()
  @IsString()
  vehicleTypeName?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  seatCapacity?: number;

  @IsOptional()
  @IsString()
  originName?: string;

  @IsOptional()
  @IsString()
  destinationName?: string;
}

export class CreateStayInventoryDto {
  @IsString()
  @IsNotEmpty()
  roomTypeId: string;

  @IsString()
  @IsNotEmpty()
  date: string;

  @IsInt()
  @Min(0)
  availableUnits: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  rateOverride?: number;
}

export class UpdateStayInventoryDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  availableUnits?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  rateOverride?: number;
}

export class CreateEscapeInventoryDto {
  @IsString()
  @IsNotEmpty()
  slotId: string;

  @IsString()
  @IsNotEmpty()
  date: string;

  @IsInt()
  @Min(0)
  availableSpots: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  rateOverride?: number;
}

export class UpdateEscapeInventoryDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  availableSpots?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  rateOverride?: number;
}

export class CreateTransportInventoryDto {
  @IsString()
  @IsNotEmpty()
  departureDatetime: string;

  @IsInt()
  @Min(0)
  availableSeats: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  rateOverride?: number;
}

export class UpdateTransportInventoryDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  availableSeats?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  rateOverride?: number;
}

export class ListingQueryDto {
  @IsOptional()
  @IsIn(LISTING_TYPES)
  type?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsIn(LISTING_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  partnerId?: string;
}

export class QuoteQueryDto {
  @IsOptional()
  @IsString()
  roomTypeId?: string;

  @IsOptional()
  @IsString()
  slotId?: string;

  @IsOptional()
  @IsString()
  inventoryId?: string;

  @IsOptional()
  @IsString()
  checkIn?: string;

  @IsOptional()
  @IsString()
  checkOut?: string;

  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsString()
  departureDatetime?: string;

  @IsOptional()
  @IsString()
  guests?: string;

  @IsOptional()
  @IsString()
  units?: string;
}
