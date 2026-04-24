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
} from '@nestjs/common';
import { FeedbackQuestionService } from './feedback-question.service';

@Controller('feedback-question')
export class FeedbackQuestionController {
  constructor(
    private readonly feedbackQuestionService: FeedbackQuestionService,
  ) {}
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode() {
    return this.feedbackQuestionService.findAll();
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneGameMode(@Param('id') id: string) {
    return this.feedbackQuestionService.findById(id);
  }
}
