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
import type { Request } from 'express';

@Controller('feedback-question')
export class FeedbackQuestionController {
  constructor(
    private readonly feedbackQuestionService: FeedbackQuestionService,
  ) {}
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode(@Req() req: Request) {
    return this.feedbackQuestionService.findAll(req.user.id);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneGameMode(@Param('id') id: string) {
    return this.feedbackQuestionService.findById(id);
  }
}
