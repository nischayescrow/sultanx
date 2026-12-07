import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PlatesService } from './plates.service';
import {
  BuyEditionDto,
  BuyPlateDto,
  HoldersQueryDto,
  PlateSearchQueryDto,
} from './dto/plates.dto';

/**
 * Number plates, player side (M20): Find your number (STO-23), Plate Drop
 * Day (STO-23b), the Crown Holders wall and owned plates. Crown bidding is
 * under `/plate-auction`.
 */
@Controller('plates')
export class PlatesController {
  constructor(private readonly plates: PlatesService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  async search(@Req() req: FastifyRequest, @Query() q: PlateSearchQueryDto) {
    return { data: await this.plates.search(this.uid(req), q) };
  }

  @Post('buy')
  @HttpCode(HttpStatus.OK)
  async buy(@Req() req: FastifyRequest, @Body() dto: BuyPlateDto) {
    return { data: await this.plates.buyDirect(this.uid(req), dto) };
  }

  @Get('drops')
  @HttpCode(HttpStatus.OK)
  async drops(@Req() req: FastifyRequest) {
    return { data: await this.plates.drops(this.uid(req)) };
  }

  /** Drop Day ticker + next drop (round 2, Ashish Q14); the client polls it. */
  @Get('drops/feed')
  @HttpCode(HttpStatus.OK)
  async feed(@Req() req: FastifyRequest) {
    return { data: await this.plates.feed(this.uid(req)) };
  }

  /** Remind me on an upcoming Drop Day (round 2, Ashish Q15). */
  @Post('drops/:id/remind')
  @HttpCode(HttpStatus.OK)
  async remind(@Req() req: FastifyRequest, @Param('id') id: string) {
    return { data: await this.plates.setDropReminder(this.uid(req), id) };
  }

  @Delete('drops/:id/remind')
  @HttpCode(HttpStatus.OK)
  async unremind(@Req() req: FastifyRequest, @Param('id') id: string) {
    return { data: await this.plates.clearDropReminder(this.uid(req), id) };
  }

  @Post('drops/:id/buy')
  @HttpCode(HttpStatus.OK)
  async buyEdition(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() dto: BuyEditionDto,
  ) {
    return { data: await this.plates.buyEdition(this.uid(req), id, dto) };
  }

  @Get('holders')
  @HttpCode(HttpStatus.OK)
  async holders(@Req() req: FastifyRequest, @Query() q: HoldersQueryDto) {
    this.uid(req);
    return {
      data: await this.plates.holders(
        q.country?.toUpperCase() ?? null,
        q.page ?? 0,
        q.limit ?? 30,
      ),
    };
  }

  @Get('mine')
  @HttpCode(HttpStatus.OK)
  async mine(@Req() req: FastifyRequest) {
    return { data: await this.plates.mine(this.uid(req)) };
  }
}
