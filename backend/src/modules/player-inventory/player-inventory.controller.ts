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
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { DefaultPlateCountryDto } from './dto/default-plate-country.dto';

@Controller('inventory')
export class PlayerInventoryController {
  constructor(
    private readonly playerInventoryService: PlayerInventoryService,
  ) {}

  /** Full or partial garage payload for the authenticated user. */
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

  /**
   * In-match sticker loadout: `{ owned: STK codes, equipped: 5 slots }`
   * (Chat #11–13, MF13). Grants the Starter Stickers to an account that owns
   * none yet.
   */
  @Get('user/stickers')
  @HttpCode(HttpStatus.OK)
  findStickerLoadout(@Req() req: FastifyRequest) {
    return this.playerInventoryService.findStickerLoadout(req.user);
  }

  /**
   * Every owned item with source + date, the stickers and the driven car
   * (M15 ownership record; Garage #5). The client's inventory = this list.
   */
  @Get('user/items')
  @HttpCode(HttpStatus.OK)
  findOwnedItems(@Req() req: FastifyRequest) {
    return this.playerInventoryService.findOwnedItems(req.user);
  }

  /**
   * Country of the shared default plate 4235 (the only plate whose country
   * changes; Number Plate Economy #3). `{ country: 'UAE' | 'KSA' | 'KWT' |
   * 'QAT' | 'BHR' | 'OMN' }`.
   */
  @Patch('user/plate-country')
  @HttpCode(HttpStatus.OK)
  setDefaultPlateCountry(
    @Req() req: FastifyRequest,
    @Body() body: DefaultPlateCountryDto,
  ) {
    return this.playerInventoryService.setDefaultPlateCountry(
      req.user,
      body.country,
    );
  }

  /**
   * Public-style profile view (level, equipped car/theme) for another player.
   * Deprecated (M09): the profile read model is GET /profile/:playerId.
   */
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

  /** Equips cosmetics and car loadouts from the garage PATCH DTO. */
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

  // TODO: remove it on production
  /** Creates missing inventories for all users (dev/bootstrap). */
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seed() {
    return this.playerInventoryService.seed();
  }

  // TODO: remove it on production
  /** Randomizes equipped slots for every user (dev/testing). */
  @AdminOnly()
  @Get('seedEquipe')
  @HttpCode(HttpStatus.OK)
  seedEquipe() {
    return this.playerInventoryService.seedEquippedItems();
  }
}
