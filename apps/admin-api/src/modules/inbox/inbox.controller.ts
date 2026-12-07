import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { RequirePermission } from '@/common/access/access.decorators';
import { SendAdminNoticeDto } from './dto/inbox.dto';
import { InboxService } from './inbox.service';

@RequirePermission('players')
@Controller('admin/inbox')
export class InboxController {
  constructor(private readonly inboxService: InboxService) {}

  @Post('notice')
  @HttpCode(HttpStatus.CREATED)
  sendNotice(@Body() dto: SendAdminNoticeDto) {
    return this.inboxService.sendAdminNotice(dto);
  }

  @Get('user/:userId')
  @HttpCode(HttpStatus.OK)
  findForUser(@Param('userId') userId: string) {
    return this.inboxService.findForUser(userId.trim());
  }
}
