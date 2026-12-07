import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  Query,
  Req,
} from '@nestjs/common';
import { FeedbackQuestionService } from './feedback-question.service';
import type { FastifyRequest } from 'fastify';

@Controller('feedback-question')
export class FeedbackQuestionController {
  constructor(
    private readonly feedbackQuestionService: FeedbackQuestionService,
  ) {}
  /** HTTP: survey question catalog localized for the authenticated player. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode(@Req() req: FastifyRequest) {
    return this.feedbackQuestionService.findAll(req.user);
  }
}
