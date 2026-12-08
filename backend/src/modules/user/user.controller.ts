import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserService } from './user.service';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import {
  AdminOnly,
  RequirePermission,
} from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.userService.findById(id.trim());
  }

  @Get('findAll')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Req() req: Request,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.userService.findAll(limit, page, all, req.user);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchUser(
    @Req() req: Request,
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text?.trim()) {
      return this.userService.findAll(limit, page, false, req.user);
    }
    return this.userService.search(text, limit, page, req.user);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: Request, @Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto, req.staffRole);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return this.userService.updateById(
      id.trim(),
      updateUserDto,
      req.user,
      req.staffRole,
      req.headers.authorization,
    );
  }

  /**
   * ADM-17b "Delete account" (ADMIN only, temporary): sign-out + block now,
   * then DriftGame's deletion job purges every collection (`deleteUserAllData`).
   */
  @Post('delete-account/:id')
  @AdminOnly()
  @HttpCode(HttpStatus.OK)
  deletePlayerAccount(@Req() req: Request, @Param('id') id: string) {
    return this.userService.deletePlayerAccount(id, req.user);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Req() req: Request, @Param('id') id: string) {
    return this.userService.deleteById(id.trim(), req.user, req.staffRole);
  }
}
