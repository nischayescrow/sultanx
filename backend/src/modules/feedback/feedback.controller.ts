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
  UnauthorizedException,
  Req,
} from '@nestjs/common';
import { FeedbackService } from './feedback.service';
import {
  CreateFeedbackDto,
  UpdateFeedbackDto,
} from './dto/create-feedback.dto';
import type { Request } from 'express';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.feedbackService.findById(id.trim());
  }

  @Get('get/user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.feedbackService.findByUserId(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createFeedbackDto: CreateFeedbackDto, @Req() req: Request) {
    if (!req || !req.user) {
      throw new UnauthorizedException();
    }

    return this.feedbackService.create(req.user.id, createFeedbackDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateFeedbackDto: UpdateFeedbackDto,
  ) {
    return this.feedbackService.updateById(id.trim(), updateFeedbackDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.feedbackService.deleteById(id.trim());
  }

  @Get('questions')
  @HttpCode(HttpStatus.OK)
  getAllQuestions() {
    return this.feedbackService.getAllQuestions();
  }
}
