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
  Query,
} from '@nestjs/common';
import { FeedbackService } from './feedback.service';
import {
  CreateFeedbackDto,
  UpdateFeedbackDto,
} from './dto/create-feedback.dto';
import type { FastifyRequest } from 'fastify';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  /** Authenticated endpoint to submit in-game feedback answers. */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createFeedbackDto: CreateFeedbackDto, @Req() req: FastifyRequest) {
    if (!req || !req.user) {
      throw new UnauthorizedException();
    }

    return this.feedbackService.create(req.user, createFeedbackDto);
  }
}
