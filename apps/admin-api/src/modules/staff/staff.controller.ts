import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminOnly } from '@/common/access/access.decorators';
import {
  CreateStaffDto,
  SetStaffActiveDto,
  SetStaffRoleDto,
  UpdateStaffProfileDto,
} from './dto/staff.dto';
import { StaffService } from './staff.service';

/** ADM-47 Staff and roles: ADMIN only, every write audited. */
@AdminOnly()
@Controller('admin/staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  list() {
    return this.staff.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  invite(@Body() dto: CreateStaffDto) {
    return this.staff.invite(dto);
  }

  /** BF34b fix 25: name and username. */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  updateProfile(@Param('id') id: string, @Body() dto: UpdateStaffProfileDto) {
    return this.staff.updateProfile(id, dto);
  }

  @Patch(':id/role')
  @HttpCode(HttpStatus.OK)
  setRole(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: SetStaffRoleDto,
  ) {
    return this.staff.setRole(id, dto.role, req.user);
  }

  @Patch(':id/status')
  @HttpCode(HttpStatus.OK)
  setActive(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: SetStaffActiveDto,
  ) {
    return this.staff.setActive(id, dto.active, req.user);
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Param('id') id: string) {
    return this.staff.resetPassword(id);
  }
}
