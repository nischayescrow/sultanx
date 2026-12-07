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
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { getContextLang } from '@/common/request-context/request-context';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { LobbyPopupService } from './lobby-popup.service';
import { LobbyPopupsQueryDto, PopupShownDto } from './dto/lobby-popups.dto';
import { PopupIdPipe } from './popup-id.pipe';

/** Lobby surfacing popups for the signed-in Captain (LOB-01i, M05). */
@Controller('lobby')
export class LobbyPopupController {
  constructor(private readonly popups: LobbyPopupService) {}

  /** Live popups this Captain may see now, priority first. */
  @Get('popups')
  @HttpCode(HttpStatus.OK)
  getPopups(@Req() req: FastifyRequest, @Query() query: LobbyPopupsQueryDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.popups.eligible(req.user, {
      build: query.build,
      platform: query.platform,
      lang: query.lang ?? getContextLang(req.user) ?? Language.ENGLISH,
    });
  }

  /** Records that the popup was shown (cooldown and caps). Idempotent per impression id. */
  @Post('popups/:id/shown')
  @HttpCode(HttpStatus.OK)
  popupShown(
    @Req() req: FastifyRequest,
    @Param('id', PopupIdPipe) id: string,
    @Body() body: PopupShownDto,
  ) {
    if (!req.user) throw new UnauthorizedException();
    return this.popups.shown(req.user, id, body.impression_id);
  }
}
