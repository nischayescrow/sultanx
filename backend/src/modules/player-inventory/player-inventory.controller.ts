import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';

import type { Request } from 'express';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto copy';

@Controller('inventory')
export class PlayerInventoryController {
  constructor(
    private readonly playerInventoryService: PlayerInventoryService,
  ) {}

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id') id: string) {
  //   return this.playerInventoryService.findById(id);
  // }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Req() req: Request) {
    return this.playerInventoryService.findByUserId(req.user.id);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ) {
    return this.playerInventoryService.updateById(id, updatePlayerInventoryDto);
  }

  @Patch('user/update')
  @HttpCode(HttpStatus.OK)
  updateByUserId(
    @Req() req: Request,
    @Body() updatePlayerInvByUserDto: UpdatePlayerInvByUserDto,
  ) {
    return this.playerInventoryService.updateByUserId(
      req.user.id,
      updatePlayerInvByUserDto,
    );
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: Request) {
    return this.playerInventoryService.create(req.user.id);
  }

  // @Delete('delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteById(@Param('id') id: string) {
  //   return this.playerInventoryService.deleteById(id.trim());
  // }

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
