import { Body, Controller, Get, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UsersService } from '../users.service';
import { UpdateUserDto } from '../dto/update-user.dto';

@ApiTags('Host Profile')
@ApiBearerAuth('access-token')
@Controller('host/profile')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostProfileController {
  constructor(private readonly users: UsersService) {}

  @Get()
  profile(@CurrentUser() user: User) {
    return this.users.getProfile(user.id);
  }

  @Patch('update')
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
}
