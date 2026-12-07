import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import * as z from 'zod';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { NotifImageService } from './notif-image.service';

const { LIVE_OPS, MARKETING, VIEWER, LEAD } = UserRole;
const uploadBody = z.strictObject({
  content_type: z.string().trim().max(40),
  data_base64: z
    .string()
    .regex(/^[A-Za-z0-9+/]+={0,2}$/)
    .max(1_000_000),
});

/**
 * BF34b NEW-14 · Template Library "media upload" (LiveOps, Marketing; ADMIN
 * always). 503 IMAGE_STORE_NOT_CONFIGURED until Nischay's bucket is set.
 */
@Controller('v1/admin')
export class NotifImageController {
  constructor(private readonly images: NotifImageService) {}

  @AdminRead(LIVE_OPS, MARKETING, VIEWER, LEAD)
  @Get('media/status')
  status() {
    return { data: this.images.status() };
  }

  @AdminOnly(LIVE_OPS, MARKETING)
  @Post('media/images')
  async upload(@Req() req: FastifyRequest, @Body() body: unknown) {
    return {
      data: await this.images.upload(
        parseBody(uploadBody, body ?? {}),
        req.user ?? null,
      ),
    };
  }
}
