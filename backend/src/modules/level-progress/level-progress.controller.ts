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
} from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';

@Controller('level-progress')
export class LevelProgressController {
  constructor(private readonly levelProgressService: LevelProgressService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.levelProgressService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.levelProgressService.findByUserId(id);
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
