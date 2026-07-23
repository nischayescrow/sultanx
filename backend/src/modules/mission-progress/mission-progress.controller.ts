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
import { MissionProgressService } from './mission-progress.service';
import {
  CreateMissionProgressDto,
  UpdateMissionProgressDto,
} from './dto/mission-progress.dto';

@Controller('mission-progress')
export class MissionProgressController {
  constructor(
    private readonly missionProgressService: MissionProgressService,
  ) {}

  @Get('list/:userId')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('userId') userId: string) {
    return this.missionProgressService.findByUserId(userId.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.missionProgressService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.missionProgressService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateMissionProgressDto) {
    return this.missionProgressService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateMissionProgressDto,
  ) {
    return this.missionProgressService.updateById(id.trim(), updateDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.missionProgressService.deleteById(id.trim());
  }
}
