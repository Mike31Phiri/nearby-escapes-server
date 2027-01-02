import { Controller, Delete, Get, HttpCode, HttpStatus, MessageEvent, Param, Patch, Post, Query, Sse, UseGuards } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { NotificationsService } from '../notifications.service';

@ApiTags('Guest Notifications')
@ApiBearerAuth('access-token')
@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('GUEST')
export class GuestNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  getAll(@CurrentUser() user: User, @Query('page') page?: string, @Query('limit') limit?: string, @Query('type') type?: string, @Query('unreadOnly') unreadOnly?: string) {
    return this.notifications.getUserNotifications(user.id, { page: page ? +page : 1, limit: limit ? +limit : 20, type, unreadOnly: unreadOnly === 'true' });
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: User) {
    return this.notifications.getUnreadCount(user.id);
  }

  // Server-sent events. A notification row is sent once and then marked
  // delivered, so a reconnect does not repeat it.
  @Get('stream')
  @Sse()
  stream(@CurrentUser() user: User): Observable<MessageEvent> {
    return this.notifications.stream(user.id);
  }

  @Patch(':id/read')
  markRead(@CurrentUser() user: User, @Param('id') id: string) {
    return this.notifications.markAsRead(user.id, id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  markAllRead(@CurrentUser() user: User) {
    return this.notifications.markAllAsRead(user.id);
  }

  @Delete(':id')
  dismiss(@CurrentUser() user: User, @Param('id') id: string) {
    return this.notifications.deleteNotification(user.id, id);
  }
}
