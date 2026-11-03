import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { SettingsService } from './settings.service';
import { DataExportService } from './data-export.service';
import { UpdateSettingsDto } from './dto/settings.dto';

/**
 * M12 Settings (canvas 7): SET-04 Audio, SET-05 Controls, SET-12 Privacy and
 * SET-14 data export. Refusals come back as `{ code, message }`; see
 * `docs/m12-settings-client-changes.md`.
 */
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly exports: DataExportService,
  ) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  @Get()
  get(@Req() req: FastifyRequest) {
    return this.settings.get(this.uid(req));
  }

  /** Partial update; returns the full settings view. */
  @Patch()
  update(@Req() req: FastifyRequest, @Body() dto: UpdateSettingsDto) {
    return this.settings.update(this.uid(req), dto);
  }

  /** SET-14 "Request": 409 EXPORT_PENDING while one is open. */
  @Post('data-export')
  @HttpCode(HttpStatus.ACCEPTED)
  requestExport(@Req() req: FastifyRequest) {
    return this.exports.request(this.uid(req));
  }

  /** Latest request (SET-14 "Requested" state); `data: null` when none. */
  @Get('data-export')
  latestExport(@Req() req: FastifyRequest) {
    return this.exports.latest(this.uid(req));
  }

  /** The Inbox "Download" button: the JSON file, owner only. */
  @Get('data-export/:id')
  async downloadExport(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<string> {
    const { filename, json } = await this.exports.download(this.uid(req), id);
    void reply.header('Content-Type', 'application/json; charset=utf-8');
    void reply.header(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    void reply.header('Cache-Control', 'no-store');
    return json;
  }
}
