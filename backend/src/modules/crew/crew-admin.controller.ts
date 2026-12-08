import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { CrewService } from './crew.service';
import { AdminCreateCrewDto } from './dto/crew.dto';

/**
 * Admin panel crew membership changes (EV-025, Ashish FINAL 2026-12-08): the
 * admin backend calls these with the staff member's own token, so the game's
 * crew service makes the change and sends `social_event` (source `admin`).
 * Support and Admin, as the admin panel's `social` write; one audit row each.
 */
@Controller('crew/admin')
export class CrewAdminController {
  constructor(private readonly crewService: CrewService) {}

  /** Create a crew with a leader (`crew_create` for the leader). */
  @Post()
  @AdminOnly(UserRole.SUPPORT)
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: AdminCreateCrewDto) {
    return this.crewService.adminCreate(dto);
  }

  /** Delete a crew (`crew_disband` for every member). */
  @Delete(':id')
  @AdminOnly(UserRole.SUPPORT)
  @HttpCode(HttpStatus.OK)
  delete(@Param('id', ParseMongoIdPipe) id: string) {
    return this.crewService.adminDelete(id);
  }

  /** Remove a member who is not the Leader (`crew_kick`). */
  @Delete(':id/members/:playerId')
  @AdminOnly(UserRole.SUPPORT)
  @HttpCode(HttpStatus.OK)
  removeMember(
    @Param('id', ParseMongoIdPipe) id: string,
    @Param('playerId') playerId: string,
  ) {
    return this.crewService.adminRemoveMember(id, playerId);
  }
}
