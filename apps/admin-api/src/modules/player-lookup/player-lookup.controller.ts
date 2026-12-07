import { Controller, Get, HttpCode, HttpStatus, Param } from '@nestjs/common';
import { RequirePermission } from '@/common/access/access.decorators';
import { PlayerLookupService } from './player-lookup.service';

@RequirePermission('players', 'read')
@Controller('admin/player-lookup')
export class PlayerLookupController {
  constructor(private readonly playerLookupService: PlayerLookupService) {}

  @Get(':userId')
  @HttpCode(HttpStatus.OK)
  lookup(@Param('userId') userId: string) {
    return this.playerLookupService.lookup(userId);
  }
}
