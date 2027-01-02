import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { ReceiptsService } from '../receipts.service';

@ApiTags('Admin Receipts')
@ApiBearerAuth('access-token')
@Controller('admin/receipts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  @Get()
  @ApiOperation({ summary: 'List receipts, optionally by status' })
  list(@Query('status') status?: string) {
    return this.receipts.listReceipts(status);
  }

  @Post(':id/regenerate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Queue one receipt again after a failed S3 upload or email',
  })
  regenerate(@Param('id') id: string) {
    return this.receipts.regenerate(id);
  }
}
