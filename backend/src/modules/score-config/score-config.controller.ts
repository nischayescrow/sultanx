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
  Query,
} from '@nestjs/common';
import { ScoreConfigService } from './score-config.service';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from './dto/score-config.dto';

@Controller('score-config')
export class ScoreConfigController {
  constructor(private readonly scoreConfigService: ScoreConfigService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: number, @Query('page') page?: number) {
    return this.scoreConfigService.findAll(
      limit ? Number(limit) : 20,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.scoreConfigService.findById(id.trim());
  }

  @Get('active/:gameModeId')
  @HttpCode(HttpStatus.OK)
  getActive(@Param('gameModeId') gameModeId: string) {
    return this.scoreConfigService.getActive(gameModeId.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateScoreConfigDto) {
    return this.scoreConfigService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateScoreConfigDto,
  ) {
    return this.scoreConfigService.updateById(id.trim(), updateDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.scoreConfigService.deleteById(id.trim());
  }

  @Post('seed')
  @HttpCode(HttpStatus.OK)
  seed() {
    return this.scoreConfigService.seed();
  }
}
