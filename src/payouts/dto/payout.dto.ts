import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsInt, IsObject, IsOptional, IsString, Min } from 'class-validator';
import { Prisma } from '@prisma/client';

export class CreatePayoutDto {
  @ApiProperty()
  @IsString()
  hostId: string;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  amount: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  commission?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  netAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  period?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  method?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  destinationDetails?: Prisma.JsonObject;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  bookingRefs?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  bookingId?: string;
}

export class ResolvePayoutDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
