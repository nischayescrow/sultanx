import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { CrewChatService } from './crew-chat.service';
import { CrewChatHistoryQueryDto, CrewChatSendDto } from './dto/crew-chat.dto';
import { CrewChatSendCode } from './crew-chat.types';

const SEND_STATUS: Record<CrewChatSendCode, HttpStatus> = {
  NOT_IN_CREW: HttpStatus.FORBIDDEN,
  EMPTY: HttpStatus.BAD_REQUEST,
  TOO_LONG: HttpStatus.BAD_REQUEST,
  STICKER_NOT_EQUIPPED: HttpStatus.BAD_REQUEST,
  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
};

@Controller('crew-chat')
export class CrewChatController {
  constructor(private readonly crewChat: CrewChatService) {}

  /** Crew Chat history: last 30 days, newest first, Block-filtered (SOC-12). */
  @Get('messages')
  @HttpCode(HttpStatus.OK)
  messages(
    @Req() req: FastifyRequest,
    @Query() query: CrewChatHistoryQueryDto,
  ) {
    if (!req.user) throw new UnauthorizedException();
    return this.crewChat.history(req.user, query.before, query.limit);
  }

  /**
   * Send text or an equipped sticker (same rules as `crew:chat:send`).
   * A refusal is an error with the localised `message` and its `code`.
   */
  @Post('messages')
  @HttpCode(HttpStatus.OK)
  async send(@Req() req: FastifyRequest, @Body() body: CrewChatSendDto) {
    if (!req.user) throw new UnauthorizedException();
    const ack = await this.crewChat.send(req.user, body);
    if (ack.ok) {
      return { data: { clientId: ack.clientId, message: ack.message } };
    }
    const status = SEND_STATUS[ack.code];
    throw new HttpException(
      {
        statusCode: status,
        code: ack.code,
        message: ack.message,
        clientId: ack.clientId,
      },
      status,
    );
  }
}
