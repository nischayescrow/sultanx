import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { PlatesAdminService } from './plates-admin.service';
import { CreateDropDto, SetSegmentDto } from './dto/plates.dto';

/** Live-ops plate config: segments (#21) and Plate Drop Days (#23–#28). */
@Controller('plates/admin')
export class PlatesAdminController {
  constructor(private readonly admin: PlatesAdminService) {}

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('segment')
  @HttpCode(HttpStatus.OK)
  segment(@Req() req: FastifyRequest, @Body() dto: SetSegmentDto) {
    return this.admin.setSegment(dto, req.user ?? null);
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Get('drops')
  @HttpCode(HttpStatus.OK)
  drops(@Query('limit') limit?: string) {
    return this.admin.listDrops(Number(limit) || 30);
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('drops')
  @HttpCode(HttpStatus.CREATED)
  createDrop(@Req() req: FastifyRequest, @Body() dto: CreateDropDto) {
    return this.admin.createDrop(dto, req.user ?? null);
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('drops/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancelDrop(@Param('id') id: string) {
    return this.admin.cancelDrop(id);
  }
}
