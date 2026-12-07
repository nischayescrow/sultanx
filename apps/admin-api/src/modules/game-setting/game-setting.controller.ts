import {
  Controller,
  Post,
  Body,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { GameSettingService } from './game-setting.service';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/game-setting')
export class GameSettingController {
  constructor(private readonly gameSettingService: GameSettingService) {}

  @Post('create/:userId')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Param('userId') userId: string,
    @Body() createGameSettingDto: CreateGameSettingDto,
  ) {
    return this.gameSettingService.create(userId, createGameSettingDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.gameSettingService.deleteById(id.trim());
  }

  @Delete('delete/user/:userId')
  @HttpCode(HttpStatus.OK)
  deleteByUserId(@Param('userId') userId: string) {
    return this.gameSettingService.deleteByUserId(userId.trim());
  }
}
