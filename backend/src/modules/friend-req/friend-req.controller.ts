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
import type { FastifyRequest } from 'fastify';
import {
  CreateFriendReqDto,
  UpdateFriendReqDto,
} from './dto/create-friend-req.dto';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('friend-req')
export class FriendReqController {
  constructor(
    private readonly friendReqService: FriendReqService,
    private readonly userService: UserService,
  ) {}

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // async findById(@Param('id', ParseMongoIdPipe) id: string) {
  //   const findReq = await this.friendReqService.findById(id);

  //   if (!findReq) throw new NotFoundException('Request do not found!');

  //   return findReq;
  // }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(@Body() createFriendReqDto: CreateFriendReqDto) {
  //   return this.friendReqService.create(createFriendReqDto);
  // }

  // @Patch('update/:id')
  // @HttpCode(HttpStatus.OK)
  // updateById(
  //   @Param('id', ParseMongoIdPipe) id: string,
  //   @Body() updateFriendReqDto: UpdateFriendReqDto,
  // ) {
  //   return this.friendReqService.update(id, updateFriendReqDto);
  // }

  // @Delete('delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteById(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.friendReqService.deleteById(id);
  // }

  // Friends
  @Get('friends/status')
  @HttpCode(HttpStatus.OK)
  async getFriendsLiveStatus(@Req() req: FastifyRequest) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }
    return await this.friendReqService.getAllFriend(req.user);
  }

  // Friend request
  @Get('friend/requests')
  @HttpCode(HttpStatus.OK)
  async getUserFriendReqs(
    @Req() req: FastifyRequest,
    @Query('type') reqType: 'sent' | 'received',
  ) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }

    if (reqType === 'sent') {
      return await this.friendReqService.getUserSentReqs(req.user);
    }

    if (reqType === 'received') {
      return await this.friendReqService.getUserReceivedReqs(req.user);
    }

    throw new BadRequestException('Invalid request type!');
  }

  // Unfriend request
  @Get('friend/remove/:friend_playerId')
  @HttpCode(HttpStatus.OK)
  async removeFriend(
    @Req() req: FastifyRequest,
    @Param('friend_playerId', ParseMongoIdPipe) friend_playerId: string,
  ) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }

    return await this.friendReqService.removeFriend(req.user, friend_playerId);
  }
}
