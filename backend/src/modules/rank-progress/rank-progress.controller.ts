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

@Controller('rank-progress')
export class RankProgressController {
  constructor(private readonly rankProgressService: RankProgressService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.rankProgressService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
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
    @Param('id') id: string,
    @Body() updateRankProgressDto: UpdateRankProgressDto,
  ) {
    return this.rankProgressService.updateById(id, updateRankProgressDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.rankProgressService.deleteById(id.trim());
  }

  @Delete('deleteByUser/:id')
  @HttpCode(HttpStatus.OK)
  deleteByUserId(@Param('id') id: string) {
    return this.rankProgressService.deleteByUserId(id.trim());
  }
}
