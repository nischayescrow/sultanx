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
import { isValidObjectId } from 'mongoose';

@Controller('friend-req')
export class FriendReqController {
  constructor(
    private readonly friendReqService: FriendReqService,
    private readonly userService: UserService,
  ) {}

  // Friends
  /** HTTP: returns the caller's friends with live profile/inventory for the friends UI. */
  @Get('friends/status')
  @HttpCode(HttpStatus.OK)
  async getFriendsLiveStatus(@Req() req: FastifyRequest) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }
    return await this.friendReqService.getAllFriend(req.user);
  }

  // Friend request
  /** HTTP: lists sent or received pending friend requests based on the `type` query param. */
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
  /** HTTP: removes an accepted friend identified by their public player id. */
  @Post('friend/remove/:friend_playerId')
  @HttpCode(HttpStatus.OK)
  async removeFriendPost(
    @Req() req: FastifyRequest,
    @Param('friend_playerId') friend_playerId: string,
  ) {
    return this.removeFriend(req, friend_playerId);
  }

  /**
   * Legacy GET form of the unfriend, kept for the shipped Unity client
   * (P0.2.7.2). New clients use `POST /friend-req/friend/remove/:id`.
   */
  @Get('friend/remove/:friend_playerId')
  @HttpCode(HttpStatus.OK)
  async removeFriend(
    @Req() req: FastifyRequest,
    @Param('friend_playerId') friend_playerId: string,
  ) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }

    if (!friend_playerId) {
      throw new BadRequestException('Invalid friend player ID!');
    }

    return await this.friendReqService.removeFriend(req.user, friend_playerId);
  }
}
