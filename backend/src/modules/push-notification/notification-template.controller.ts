import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateNotificationTemplateDto,
  CreateTemplateVersionDto,
  SubmitTemplateDto,
} from './dto/notification-template.dto';
import { NotificationTemplateService } from './notification-template.service';
import { PushAccessGuard } from './push-access.guard';
import { RequirePermission } from '@/common/access/access.decorators';

@UseGuards(PushAccessGuard)
@RequirePermission('notifications')
@Controller('admin/push-notification')
export class NotificationTemplateController {
  constructor(private readonly templateService: NotificationTemplateService) {}

  @Get('template/catalog')
  @HttpCode(HttpStatus.OK)
  catalog() {
    return this.templateService.catalog();
  }

  @Get('template/ready')
  @HttpCode(HttpStatus.OK)
  ready() {
    return this.templateService.listReady();
  }

  @Get('template/search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('status') status: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    return this.templateService.search(text, status, limit, page);
  }

  @Get('template/find/:id')
  @HttpCode(HttpStatus.OK)
  find(@Param('id') id: string) {
    this.assertId(id);
    return this.templateService.find(id);
  }

  @Post('template/create')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: Request, @Body() dto: CreateNotificationTemplateDto) {
    return this.templateService.create(dto, req.user);
  }

  @Post('template/version')
  @HttpCode(HttpStatus.CREATED)
  createVersion(@Req() req: Request, @Body() dto: CreateTemplateVersionDto) {
    return this.templateService.createVersion(dto, req.user);
  }

  @Post('template/image')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2_000_000 } }))
  uploadImage(
    @UploadedFile()
    file: { buffer?: Buffer; mimetype?: string; size?: number } | undefined,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Choose an image file');
    }
    return this.templateService.uploadImage(file.buffer, file.mimetype ?? '');
  }

  @Post('template/submit')
  @HttpCode(HttpStatus.OK)
  submit(@Req() req: Request, @Body() dto: SubmitTemplateDto) {
    return this.templateService.submit(dto, req.user);
  }

  @Post('template/archive/:id')
  @HttpCode(HttpStatus.OK)
  archive(@Req() req: Request, @Param('id') id: string) {
    this.assertId(id);
    return this.templateService.archive(id, req.user);
  }

  private assertId(id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid template id!');
    }
  }
}
