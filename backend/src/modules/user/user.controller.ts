import {
  Controller,
  Get,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { UserService } from './user.service';
import type { FastifyRequest } from 'fastify';
import { UpdateUserByClientDto } from './dto/updateUserByClient.dto';
import { UserFieldsQueryDto } from './dto/user-fields.query.dto';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('find')
  @HttpCode(HttpStatus.OK)
  /** Returns the authenticated user's client profile, optionally field-filtered. */
  async findById(
    @Req() req: FastifyRequest,
    @Query() query: UserFieldsQueryDto,
  ) {
    const findUser = await this.userService.findById(
      req.user,
      false,
      undefined,
      query.fields,
    );

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    return findUser;
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  /** Paginated player search by name or 10-digit player id, excluding friends. */
  searchUser(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Req() req: FastifyRequest,
  ) {
    return this.userService.search(req.user, text, limit, page);
  }

  @Patch('update')
  @HttpCode(HttpStatus.OK)
  /** Updates allowed profile fields and returns refreshed client user payload. */
  updateUserProfile(
    @Req() req: FastifyRequest,
    @Body() updateUserDto: UpdateUserByClientDto,
  ) {
    return this.userService.updateUserProfile(req.user, updateUserDto);
  }

  @Delete('delete/me')
  @HttpCode(HttpStatus.OK)
  /** Schedules account deletion (creates pending delete request). */
  deleteById(@Req() req: FastifyRequest) {
    return this.userService.deleteById(req.user);
  }
}
