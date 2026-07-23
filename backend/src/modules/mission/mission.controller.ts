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
import { MissionService } from './mission.service';
import { CreateMissionDto, UpdateMissionDto } from './dto/mission.dto';

@Controller('missions')
export class MissionController {
  constructor(private readonly missionService: MissionService) {}

  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActive() {
    return this.missionService.findActive();
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.missionService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.missionService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createMissionDto: CreateMissionDto) {
    return this.missionService.create(createMissionDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateMissionDto: UpdateMissionDto,
  ) {
    return this.missionService.updateById(id.trim(), updateMissionDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.missionService.deleteById(id.trim());
  }
}
