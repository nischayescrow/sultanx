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
import {
  CreateFeedbackQuestionDto,
  UpdateFeedbackQuestionDto,
} from './dto/createFeedbackQue.dto';

@Controller('admin/feedback-question')
export class FeedbackQuestionController {
  constructor(
    private readonly feedbackQuestionService: FeedbackQuestionService,
  ) {}
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode(@Query('limit') limit: number, @Query('page') page: number) {
    return this.feedbackQuestionService.findAll(limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneGameMode(@Param('id') id: string) {
    return this.feedbackQuestionService.findById(id);
  }
}
