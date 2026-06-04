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
  Req,
} from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';
import type { Request } from 'express';

@Controller('level-progress')
export class LevelProgressController {
  constructor(private readonly levelProgressService: LevelProgressService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.levelProgressService.findById(id.trim());
  }

  @Get('user/popup')
  @HttpCode(HttpStatus.OK)
  recentPopUp(@Req() req: Request) {
    return this.levelProgressService.getUserLevelPopUp(req.user.id);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createLevelProgressDto: CreateLevelProgressDto) {
    return this.levelProgressService.create(createLevelProgressDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateLevelProgressDto: UpdateLevelProgressDto,
  ) {
    return this.levelProgressService.updateById(id, updateLevelProgressDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.levelProgressService.deleteById(id.trim());
  }
}
