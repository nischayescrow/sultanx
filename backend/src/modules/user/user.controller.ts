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
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  async findById(@Req() req: FastifyRequest) {
    const findUser = await this.userService.findById(req.user);

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    return findUser;
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchUser(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Req() req: FastifyRequest,
  ) {
    return this.userService.search(req.user, text, limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateUserProfile(
    @Req() req: FastifyRequest,
    @Body() updateUserDto: UpdateUserByClientDto,
  ) {
    return this.userService.updateUserProfile(req.user, updateUserDto);
  }

  @Delete('delete/me')
  @HttpCode(HttpStatus.OK)
  deleteById(@Req() req: FastifyRequest) {
    return this.userService.deleteById(req.user);
  }
}
