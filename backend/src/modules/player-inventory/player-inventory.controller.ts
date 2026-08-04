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

import type { FastifyRequest } from 'fastify';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto';
import { Public } from '@/common/decorators/public.decorator';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('inventory')
export class PlayerInventoryController {
  constructor(
    private readonly playerInventoryService: PlayerInventoryService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.playerInventoryService.findById(id);
  }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Req() req: FastifyRequest) {
    return this.playerInventoryService.findByUserId(req.user);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ) {
    return this.playerInventoryService.updateById(id, updatePlayerInventoryDto);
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

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(@Req() req: FastifyRequest) {
  //   return this.playerInventoryService.create(req.user);
  // }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.playerInventoryService.deleteById(id);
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
