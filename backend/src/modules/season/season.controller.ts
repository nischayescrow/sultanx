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
import { SeasonService } from './season.service';
import { CreateSeasonDto, UpdateSeasonDto } from './dto/season.dto';

@Controller('seasons')
export class SeasonController {
  constructor(private readonly seasonService: SeasonService) {}

  /** Lists seasons marked active (typically one in v1). */
  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActive() {
    return this.seasonService.findActive();
  }

  /** Admin paginated season catalog. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.seasonService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  /** Loads one season by Mongo document id. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.seasonService.findById(id.trim());
  }

  /** Loads season by numeric seasonId (used by rank/mission systems). */
  @Get('season-id/:seasonId')
  @HttpCode(HttpStatus.OK)
  findBySeasonId(@Param('seasonId') seasonId: string) {
    return this.seasonService.findBySeasonId(Number(seasonId));
  }

  /** Creates a season; activating one deactivates others. */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createSeasonDto: CreateSeasonDto) {
    return this.seasonService.create(createSeasonDto);
  }

  /** Updates season metadata and optional active flag. */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateSeasonDto: UpdateSeasonDto,
  ) {
    return this.seasonService.updateById(id.trim(), updateSeasonDto);
  }

  /** Deletes a season document and clears list caches. */
  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.seasonService.deleteById(id.trim());
  }
}
