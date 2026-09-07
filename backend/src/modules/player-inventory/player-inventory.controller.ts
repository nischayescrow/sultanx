import {
  Controller,
  Get,
  Body,
  Patch,
  Param,
  HttpCode,
  HttpStatus,
  Req,
  Query,
} from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';

import type { FastifyRequest } from 'fastify';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto';
import { InventoryFieldsQueryDto } from './dto/inventory-fields.query.dto';
import { Public } from '@/common/decorators/public.decorator';

@Controller('inventory')
export class PlayerInventoryController {
  constructor(
    private readonly playerInventoryService: PlayerInventoryService,
  ) {}

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(
    @Req() req: FastifyRequest,
    @Query() query: InventoryFieldsQueryDto,
  ) {
    return this.playerInventoryService.findByUserId(
      req.user,
      undefined,
      query.fields,
    );
  }

  @Get('profile/:playerId')
  @HttpCode(HttpStatus.OK)
  findOtherPlayerProfile(
    @Req() req: FastifyRequest,
    @Param('playerId') playerId: string,
  ) {
    return this.playerInventoryService.findOtherPlayerProfile(
      req.user,
      playerId,
    );
  }

  @Patch('user/update')
  @HttpCode(HttpStatus.OK)
  updateByUserId(
    @Req() req: FastifyRequest,
    @Body() updatePlayerInvByUserDto: UpdatePlayerInvByUserDto,
  ) {
    return this.playerInventoryService.updateByUserId(
      req.user,
      updatePlayerInvByUserDto,
    );
  }

  @Public()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seed() {
    return this.playerInventoryService.seed();
  }

  @Get('seedEquipe')
  @HttpCode(HttpStatus.OK)
  seedEquipe() {
    return this.playerInventoryService.seedEquippedItems();
  }
}
