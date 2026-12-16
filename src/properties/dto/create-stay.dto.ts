import { IsString, IsOptional, IsInt, Min, IsEnum, IsBoolean, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CreatePropertyPolicyDto } from './property-policy.dto';
import { StayUnitType } from '@prisma/client';


export class CreateStayDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  rate?: number; // in Ngwee per night

  @IsOptional()
  @IsEnum(StayUnitType)
  unitType?: StayUnitType;

  @IsOptional()
  @IsInt()
  @Min(1)
  inventoryCount?: number;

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

export class UpdateStayDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  rate?: number;

  @IsOptional()
  @IsEnum(StayUnitType)
  unitType?: StayUnitType;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

}
