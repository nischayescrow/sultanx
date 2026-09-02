import { Controller } from '@nestjs/common';
import { SeasonService } from './season.service';

// FUTURE: restore when re-enabling season APIs
// import {
//   Body, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query,
// } from '@nestjs/common';
// import { CreateSeasonDto, UpdateSeasonDto } from './dto/season.dto';

/**
 * Season HTTP APIs are disabled on the player backend.
 * Season documents are created/updated via the admin app or Mongo directly.
 * When re-enabling routes here, decorate mutating handlers with @AdminOnly().
 */
@Controller('seasons')
export class SeasonController {
  // Kept for DI when APIs are re-enabled
  constructor(private readonly seasonService: SeasonService) {
    void this.seasonService;
  }

  /*
  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActive() {
    return this.seasonService.findActive();
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.seasonService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.seasonService.findById(id.trim());
  }

  @Get('season-id/:seasonId')
  @HttpCode(HttpStatus.OK)
  findBySeasonId(@Param('seasonId') seasonId: string) {
    return this.seasonService.findBySeasonId(Number(seasonId));
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createSeasonDto: CreateSeasonDto) {
    return this.seasonService.create(createSeasonDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateSeasonDto: UpdateSeasonDto,
  ) {
    return this.seasonService.updateById(id.trim(), updateSeasonDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.seasonService.deleteById(id.trim());
  }
  */
}
