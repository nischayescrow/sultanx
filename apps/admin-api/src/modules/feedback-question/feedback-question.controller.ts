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
} from './dto/create-feedback-question.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('liveops')
@Controller('admin/feedback-question')
export class FeedbackQuestionController {
  constructor(
    private readonly feedbackQuestionService: FeedbackQuestionService,
  ) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createFeedbackQuestion(
    @Body() createFeedbackQuestionDto: CreateFeedbackQuestionDto,
  ) {
    return this.feedbackQuestionService.create(createFeedbackQuestionDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllFeedbackQuestions(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.feedbackQuestionService.findAll(limit, page, all);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneFeedbackQuestion(@Param('id') id: string) {
    return this.feedbackQuestionService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchFeedbackQuestions(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.feedbackQuestionService.findAll(limit, page, false);
    }

    return this.feedbackQuestionService.search(text.trim(), limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateFeedbackQuestion(
    @Param('id') id: string,
    @Body() updateFeedbackQuestionDto: UpdateFeedbackQuestionDto,
  ) {
    return this.feedbackQuestionService.updateById(
      id.trim(),
      updateFeedbackQuestionDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeFeedbackQuestion(@Param('id') id: string) {
    return this.feedbackQuestionService.deleteById(id.trim());
  }
}
