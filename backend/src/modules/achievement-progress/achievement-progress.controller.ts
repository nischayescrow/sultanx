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
  Req,
} from '@nestjs/common';
import { AchievementProgressService } from './achievement-progress.service';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './dto/achievement-progress.dto';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { Public } from '@/common/decorators/public.decorator';

@Controller('achievement-progress')
export class AchievementProgressController {
  constructor(
    private readonly achmtProgressService: AchievementProgressService,
  ) {}

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.achmtProgressService.findById(id);
  // }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  async findByUserId(@Query('id') id: string, @Req() req: FastifyRequest) {
    return await this.achmtProgressService.getUserAchmts(id ?? req.user);
  }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(@Body() createAchmtProgressDto: CreateAchmtProgressDto) {
  //   return this.achmtProgressService.create(createAchmtProgressDto);
  // }

  // @Patch('update/:id')
  // @HttpCode(HttpStatus.OK)
  // updateById(
  //   @Param('id', ParseMongoIdPipe) id: string,
  //   @Body() updateAchmtProgressDto: UpdateAchmtProgressDto,
  // ) {
  //   return this.achmtProgressService.updateById(id, updateAchmtProgressDto);
  // }

  // @Delete('delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteById(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.achmtProgressService.deleteById(id);
  // }

  @Public()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedAchievement() {
    return this.achmtProgressService.seedAchievement();
  }
}
