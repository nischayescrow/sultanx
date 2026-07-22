import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import type { FastifyRequest } from 'fastify';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';

@Controller('level-progress')
export class LevelProgressController {
  constructor(private readonly levelProgressService: LevelProgressService) {}

  @Get('user/popup')
  @HttpCode(HttpStatus.OK)
  recentPopUp(@Req() req: FastifyRequest) {
    return this.levelProgressService.getUserLevelPopUp(req.user);
  }

  // @Get('userAll/:id')
  // @HttpCode(HttpStatus.OK)
  // userAll(@Param('id') id: string) {
  //   return this.levelProgressService.findByUserId(id.trim());
  // }

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id') id: string) {
  //   return this.levelProgressService.findById(id.trim());
  // }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(@Body() createLevelProgressDto: CreateLevelProgressDto) {
  //   return this.levelProgressService.create(createLevelProgressDto);
  // }

  // @Patch('update/:id')
  // @HttpCode(HttpStatus.OK)
  // updateById(
  //   @Param('id') id: string,
  //   @Body() updateLevelProgressDto: UpdateLevelProgressDto,
  // ) {
  //   return this.levelProgressService.updateById(id, updateLevelProgressDto);
  // }

  // @Delete('delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteById(@Param('id') id: string) {
  //   return this.levelProgressService.deleteById(id.trim());
  // }

  // @Delete('deleteByUser/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteByUserId(@Param('id') id: string) {
  //   return this.levelProgressService.deleteByUserId(id.trim());
  // }

  @Get('test')
  @HttpCode(HttpStatus.OK)
  findById(@Req() req: FastifyRequest) {
    return this.levelProgressService.updatePlayerLevel(req.user);
  }
}
