import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateChallengeDto,
  UpdateChallengeDto,
} from './dto/challenge.dto';
import { ChallengeService } from './challenge.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('design')
@Controller('admin/challenge')
export class ChallengeController {
  constructor(private readonly challengeService: ChallengeService) {}

  @Get('delete-check/:id')
  @HttpCode(HttpStatus.OK)
  getDeleteStatus(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid challenge id!');
    }
    return this.challengeService.getDeleteStatus(id.trim());
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid challenge id!');
    }
    return this.challengeService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.challengeService.findAll(limit, page);
    }
    return this.challengeService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateChallengeDto) {
    return this.challengeService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateChallengeDto,
  ) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid challenge id!');
    }
    return this.challengeService.updateById(id.trim(), updateDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid challenge id!');
    }
    return this.challengeService.deleteById(id.trim());
  }
}
