import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CancellationPolicy, ExperienceType } from '@prisma/client';

export class ExperienceSlotInputDto {
  @ApiProperty({ example: '08:30' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime: string;

  @ApiProperty({ example: '10:30' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  endTime: string;

  @ApiPropertyOptional({ example: 'Morning Safari' })
  @IsOptional()
  @IsString()
  label?: string;

  @ApiProperty({ example: 12, minimum: 1 })
  @IsInt()
  @Min(1)
  maxCapacity: number;
}

export class ExperienceGuestPriceTierDto {
  @ApiProperty({ example: 10, minimum: 2, description: 'Guest count from which this rate applies to the entire party' })
  @IsInt()
  @Min(2)
  minGuests: number;

  @ApiProperty({ example: 25000, minimum: 0, description: 'Price per guest in Ngwee' })
  @IsInt()
  @Min(0)
  rate: number;
}

export class CreateExperienceDto {
  @ApiProperty({ example: 'Sunrise Wildlife Safari' })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: 'A guided wildlife safari through the reserve.' })
  @IsOptional()
  @IsString()
  overview?: string;

  @ApiPropertyOptional({ example: 125000, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  rate?: number;

  @ApiPropertyOptional({ type: [ExperienceGuestPriceTierDto], example: [{ minGuests: 10, rate: 25000 }] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExperienceGuestPriceTierDto)
  guestPriceTiers?: ExperienceGuestPriceTierDto[];

  @ApiPropertyOptional({ enum: ExperienceType })
  @IsOptional()
  @IsEnum(ExperienceType)
  experienceType?: ExperienceType;

  @ApiPropertyOptional({ enum: CancellationPolicy })
  @IsOptional()
  @IsEnum(CancellationPolicy)
  cancellationPolicy?: CancellationPolicy;

  @ApiPropertyOptional({ example: 'Main lodge reception' })
  @IsOptional()
  @IsString()
  meetingPoint?: string;

  @ApiPropertyOptional({ example: 'Plot 12, Livingstone' })
  @IsOptional()
  @IsString()
  meetingPointAddress?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  inclusions?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  exclusions?: string[];

  @ApiPropertyOptional({ type: [Object] })
  @IsOptional()
  @IsArray()
  itinerary?: unknown[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  additionalInfo?: string[];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ type: [ExperienceSlotInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExperienceSlotInputDto)
  slots: ExperienceSlotInputDto[];

  @IsOptional()
  @IsArray()
  tags?: unknown[];

  @IsOptional()
  @IsArray()
  recommendations?: unknown[];
}

export class UpdateExperienceDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  overview?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  rate?: number;

  @ApiPropertyOptional({ type: [ExperienceGuestPriceTierDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExperienceGuestPriceTierDto)
  guestPriceTiers?: ExperienceGuestPriceTierDto[];

  @IsOptional()
  @IsEnum(ExperienceType)
  experienceType?: ExperienceType;

  @IsOptional()
  @IsEnum(CancellationPolicy)
  cancellationPolicy?: CancellationPolicy;

  @IsOptional()
  @IsString()
  meetingPoint?: string;

  @IsOptional()
  @IsString()
  meetingPointAddress?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  inclusions?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  exclusions?: string[];

  @IsOptional()
  @IsArray()
  itinerary?: unknown[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  additionalInfo?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExperienceSlotInputDto)
  slots?: ExperienceSlotInputDto[];
}
