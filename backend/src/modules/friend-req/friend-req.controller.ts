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
  Query,
  NotFoundException,
  UnauthorizedException,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { FriendReqService } from './friend-req.service';
import { UserService } from '../user/user.service';
import type { Request } from 'express';
import { CreateFriendReqDto } from './dto/create-friend-req.dto';
import { UpdateFriendReqDto } from './dto/update-friend-req.dto';

@Controller('friend-req')
export class FriendReqController {
  constructor(
    private readonly friendReqService: FriendReqService,
    private readonly userService: UserService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  async findById(@Param('id') id: string) {
    const findReq = await this.friendReqService.findById(id.trim());

    if (!findReq) throw new NotFoundException('Request do not found!');

    return findReq;
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createFriendReqDto: CreateFriendReqDto) {
    return this.friendReqService.create(createFriendReqDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateFriendReqDto: UpdateFriendReqDto,
  ) {
    return this.friendReqService.update(id.trim(), updateFriendReqDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.friendReqService.deleteById(id.trim());
  }

  // Friends
  @Get('friends/status')
  @HttpCode(HttpStatus.OK)
  async getFriendsLiveStatus(@Req() req: Request) {
    if (!req.user || !req.user.id) {
      throw new UnauthorizedException();
    }
    return await this.friendReqService.getAllFriend(req.user.id);
  }

  // Friend request
  @Get('friend/requests')
  @HttpCode(HttpStatus.OK)
  async getUserFriendReqs(
    @Req() req: Request,
    @Query('type') reqType: 'sent' | 'received',
  ) {
    if (!req.user || !req.user.id) {
      throw new UnauthorizedException();
    }

    if (reqType === 'sent') {
      return await this.friendReqService.getUserSentReqs(req.user.id);
    }

    if (reqType === 'received') {
      return await this.friendReqService.getUserReceivedReqs(req.user.id);
    }

    throw new BadRequestException('Invalid request type!');
  }

  // Unfriend request
  @Get('friend/remove/:friend_id')
  @HttpCode(HttpStatus.OK)
  async removeFriend(
    @Req() req: Request,
    @Param('friend_id') friend_id: string,
  ) {
    if (!req.user || !req.user.id) {
      throw new UnauthorizedException();
    }

    return await this.friendReqService.removeFriend(req.user.id, friend_id);
  }
}
