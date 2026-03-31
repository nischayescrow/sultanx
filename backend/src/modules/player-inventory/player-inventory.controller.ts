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
  UnauthorizedException,
} from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { CreatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import { UpdatePlayerInventoryDto } from './dto/update-player-inventory.dto';
import type { Request } from 'express';

@Controller('player-inventory')
export class PlayerInventoryController {
  constructor(
    private readonly playerInventoryService: PlayerInventoryService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.playerInventoryService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.playerInventoryService.findByUserId(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createPlayerInventoryDto: CreatePlayerInventoryDto,
    @Req() req: Request,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.playerInventoryService.create(
      req.user.id,
      createPlayerInventoryDto,
    );
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ) {
    return this.playerInventoryService.updateById(
      id.trim(),
      updatePlayerInventoryDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.playerInventoryService.deleteById(id.trim());
  }
}
