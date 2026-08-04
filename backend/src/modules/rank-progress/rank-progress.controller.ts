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
} from '@nestjs/common';
import { RankProgressService } from './rank-progress.service';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from './dto/create-rank-progress.dto';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('rank-progress')
export class RankProgressController {
  constructor(private readonly rankProgressService: RankProgressService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.rankProgressService.findById(id);
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id', ParseMongoIdPipe) id: string) {
    return this.rankProgressService.findByUserId(id);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createRankProgressDto: CreateRankProgressDto) {
    return this.rankProgressService.create(createRankProgressDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateRankProgressDto: UpdateRankProgressDto,
  ) {
    return this.rankProgressService.updateById(id, updateRankProgressDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.rankProgressService.deleteById(id);
  }

  @Delete('deleteByUser/:id')
  @HttpCode(HttpStatus.OK)
  deleteByUserId(@Param('id', ParseMongoIdPipe) id: string) {
    return this.rankProgressService.deleteByUserId(id);
  }
}
