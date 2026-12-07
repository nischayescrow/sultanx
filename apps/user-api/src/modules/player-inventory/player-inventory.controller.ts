import {
  Controller,
  Get,
  Body,
  Patch,
  Post,
  Put,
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
import {
  DefaultPlateCountryDto,
  DeviceRegionDto,
} from './dto/default-plate-country.dto';
import { GarageEquipService } from './garage-equip.service';
import {
  GarageDecalDto,
  GarageEquipAllDto,
  GarageEquipDto,
  GarageRestoreKitDto,
  GarageStickersDto,
} from './dto/garage-equip.dto';

@Controller('inventory')
export class PlayerInventoryController {
  constructor(
    private readonly playerInventoryService: PlayerInventoryService,
    private readonly garage: GarageEquipService,
  ) {}

  /**
   * M16 Garage loadout: selected car, identity slots, every owned car's
   * accessories + decals + plate (+ factory kit), sticker slots, VIP state.
   * The race, Lobby and Profile read the selected car + its loadout here.
   */
  @Get('user/loadout')
  @HttpCode(HttpStatus.OK)
  garageLoadout(@Req() req: FastifyRequest) {
    return this.garage.loadout(req.user);
  }

  /** M16: equip one slot, instant, no confirmation (Garage #12). */
  @Patch('user/equip')
  @HttpCode(HttpStatus.OK)
  garageEquip(@Req() req: FastifyRequest, @Body() body: GarageEquipDto) {
    return this.garage.equip(req.user, body);
  }

  /** M16: 'Equip on all cars' (never Decals or the Plate; no dialog). */
  @Patch('user/equip-all-cars')
  @HttpCode(HttpStatus.OK)
  garageEquipAll(
    @Req() req: FastifyRequest,
    @Body() body: GarageEquipAllDto,
  ) {
    return this.garage.equipAllCars(req.user, body);
  }

  /** M16: place / move / scale / clear one decal zone on one car. */
  @Put('user/decal')
  @HttpCode(HttpStatus.OK)
  garageDecal(@Req() req: FastifyRequest, @Body() body: GarageDecalDto) {
    return this.garage.setDecal(req.user, body);
  }

  /** M16 INV-04: the 5 sticker slots in order (a 6th is refused). */
  @Put('user/stickers')
  @HttpCode(HttpStatus.OK)
  garageStickers(
    @Req() req: FastifyRequest,
    @Body() body: GarageStickersDto,
  ) {
    return this.garage.setStickers(req.user, body.slots);
  }

  /** M16 INV-02: Restore factory kit (one free tap). */
  @Post('user/restore-kit')
  @HttpCode(HttpStatus.OK)
  garageRestoreKit(
    @Req() req: FastifyRequest,
    @Body() body: GarageRestoreKitDto,
  ) {
    return this.garage.restoreKit(req.user, body.carSkinAssetId);
  }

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
   * Device region after sign-up / login (Number Plate Economy #3): the
   * default plate takes its GCC country, else UAE, while the country is
   * still a default. `{ region: 'SA' }` → `{ assetId, country, applied }`.
   */
  @Patch('user/plate-country/region')
  @HttpCode(HttpStatus.OK)
  applyDeviceRegion(@Req() req: FastifyRequest, @Body() body: DeviceRegionDto) {
    return this.playerInventoryService.applyDeviceRegion(req.user, body.region);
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
