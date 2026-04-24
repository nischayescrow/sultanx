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

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createGameMode(@Body() createFeedbackQuestionDto: CreateFeedbackQuestionDto) {
    return this.feedbackQuestionService.create(createFeedbackQuestionDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode(@Query('limit') limit: number, @Query('page') page: number) {
    return this.feedbackQuestionService.findAll(limit, page);
    // return this.feedbackQuestionService.findAll();
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneGameMode(@Param('id') id: string) {
    return this.feedbackQuestionService.findById(id);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchUser(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.feedbackQuestionService.findAll(limit, page);
      // return this.feedbackQuestionService.findAll();
    } else {
      return this.feedbackQuestionService.search(text, limit, page);
    }
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateGameMode(
    @Param('id') id: string,
    @Body() updateFeedbackQuestionDto: UpdateFeedbackQuestionDto,
  ) {
    return this.feedbackQuestionService.updateById(
      id,
      updateFeedbackQuestionDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeGameMode(@Param('id') id: string) {
    return this.feedbackQuestionService.deleteById(id);
  }
}
