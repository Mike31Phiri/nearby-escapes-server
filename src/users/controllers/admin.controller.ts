import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UsersService } from '../users.service';
import { UpdateUserDto } from '../dto/update-user.dto';
import { CreateAdminUserDto, UpdateAdminUserDto } from '../dto/admin-user.dto';

@ApiTags('Admin Users')
@ApiBearerAuth('access-token')
@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  @Get('profile')
  profile(@CurrentUser() user: User) {
    return this.users.getProfile(user.id);
  }

  @Patch('profile')
  update(@CurrentUser() user: User, @Body() dto: UpdateUserDto) {
    return this.users.updateProfile(user.id, dto);
  }

  @Post('profile/avatar')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('avatar'))
  uploadAvatar(@CurrentUser() user: User, @UploadedFile() file: Express.Multer.File) {
    const url = (file as any).location ?? `/uploads/${(file as any).filename}`;
    return this.users.updateProfile(user.id, { avatar: url });
  }

  @Get()
  list(
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('sortBy') sortBy?: string,
    @Query('order') order?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.users.findAll({ search, role, sortBy, order, page, limit });
  }

  @Post()
  create(@Body() dto: CreateAdminUserDto) {
    return this.users.createUser(dto);
  }

  @Patch(':id')
  updateOne(@Param('id') id: string, @Body() dto: UpdateAdminUserDto) {
    return this.users.updateUser(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: User) {
    return this.users.deleteUser(id, user.id);
  }
}
