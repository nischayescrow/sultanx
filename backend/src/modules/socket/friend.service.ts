import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { FriendReqStatus } from '../user/schemas/friendReq.schema';
import { UserService } from '../user/user.service';
import { FriendReqService } from '../user/friendReq.service';

@Injectable()
export class FriendService {
  constructor(
    @Inject(REDIS_CLIENT) private redis: Redis,
    @Inject(UserService) private userService: UserService,
    @Inject(FriendReqService) private friendReqService: FriendReqService,
  ) {}

  // Friends
  async sentFriendReq(
    client: Socket,
    server: Server,
    payload: { sender_id: string; receiver_id: string },
  ) {
    try {
      // console.log('sentFriendReq:Payload: ', payload);

      // Check if they are already friends
      const sender = await this.userService.findById(
        payload.sender_id,
        false,
        false,
      );

      if (!sender || !sender.data) {
        client.emit('message', { status: 400, message: 'Invalid Sender id!' });
        return;
      }

      const receiver = await this.userService.findById(
        payload.receiver_id,
        false,
        false,
      );

      if (!receiver || !receiver.data) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Receiver id!',
        });
        return;
      }

      let isAlreadyFriend: boolean = false;

      const getSenderFriends = await this.userService.getFriendsList(
        sender.data.id,
      );

      console.log('getSenderFriends: ', getSenderFriends);

      if (
        getSenderFriends &&
        getSenderFriends.data &&
        getSenderFriends.data.length > 0
      ) {
        for (let frn of getSenderFriends.data) {
          if (frn.friend_id === receiver.data.id) {
            isAlreadyFriend = true;
            break;
          }
        }
      }

      if (isAlreadyFriend) {
        client.emit('message', {
          status: 400,
          message: `User already in friends list`,
        });
        return;
      }

      const getUserSentReqs = await this.userService.getUserSentReq(
        sender.data.id,
      );

      console.log('getUserSentReqs: ', getUserSentReqs);

      // if there is already pending request
      if (getUserSentReqs && getUserSentReqs.data.length > 0) {
        const exist = getUserSentReqs.data.filter(
          (r) =>
            r.receiver &&
            r.receiver.id === receiver.data.id &&
            r.status === FriendReqStatus.PENDING,
        );

        console.log('friend-req-exist: ', exist);

        if (exist && exist.length > 0) {
          client.emit('message', {
            status: 400,
            message: `Friend request still pending from user`,
          });
          return;
        }
      }

      //Send friend request
      const sockets = await server.fetchSockets();

      const findReceiverSocket = await this.redis.hget(
        `sessions:${payload.receiver_id}`,
        'socket_id',
      );

      // console.log('findReceiverSocket: ', findReceiverSocket);

      const liveUser = sockets.filter((sck) => sck.id === findReceiverSocket);

      // console.log('liveUser: ', liveUser ? true : false);

      const friendRequest = await this.friendReqService.createFriendRequest(
        payload.sender_id,
        payload.receiver_id,
      );

      // console.log('friendRequest: ', friendRequest);

      if (liveUser && liveUser.length > 0) {
        const findUser = await this.userService.findById(client.data.user);

        if (!findUser || !findUser.data) {
          client.disconnect();
          throw new UnauthorizedException('User do not found!');
        }

        server.to(String(findReceiverSocket)).emit('friend:request:received', {
          request: {
            id: friendRequest.id,
            sender: {
              id: sender.data.id,
              first_name: sender.data.first_name,
              last_name: sender.data.last_name,
              email: sender.data.email,
              picture: sender.data.picture,
            },
          },
          message: `Friend request received from "${findUser.data.first_name + ' ' + findUser.data.last_name}"`,
        });

        await this.friendReqService.updateFriendReqStatus(
          String(friendRequest.id),
          FriendReqStatus.SENT,
        );

        // console.log('friendRequest: ', friendRequest);

        client.emit('message', {
          status: 200,
          message: `Friend request sent successfully`,
        });
      } else {
        // Receiver is not live
        await this.friendReqService.updateFriendReqStatus(
          String(friendRequest.id),
          FriendReqStatus.PENDING,
        );

        client.emit('message', {
          status: 200,
          message: `Friend request sent successfully`,
        });
      }

      // sentFriendRequests add into sender;
      await this.userService.addSentFriendReq(
        String(friendRequest.sender_id),
        friendRequest.id,
      );

      // receviedFriendRequests add into sender;
      await this.userService.addReceviedFriendReq(
        String(friendRequest.receiver_id),
        friendRequest.id,
      );

      // console.log('result: ', result);
    } catch (error) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async friendReqAccepted(
    client: Socket,
    server: Server,
    payload: { requestId: string },
  ) {
    try {
      const sockets = await server.fetchSockets();

      const findReqest = await this.friendReqService.findById(
        payload.requestId,
      );

      if (!findReqest) {
        client.emit('message', {
          status: 400,
          server: `Friend Request do not found!`,
        });
        return;
      }

      const findSenderSocket = await this.redis.hget(
        `sessions:${findReqest.sender_id}`,
        'socket_id',
      );

      // console.log('findSenderSocket: ', findSenderSocket);

      const liveUser = sockets.filter((sck) => sck.id === findSenderSocket);

      const findUser = await this.userService.findById(client.data.user);

      if (!findUser || !findUser.data) {
        client.disconnect();
        throw new UnauthorizedException('User do not found!');
      }

      if (liveUser && liveUser.length > 0) {
        server.to(String(findSenderSocket)).emit('message', {
          status: 200,
          message: `Friend request accepted by "${findUser.data.first_name + ' ' + findUser.data.last_name}"`,
        });
      } else {
        // sender is not live
        client.emit('message', {
          status: 200,
          message: `Friend request accepted successfully!`,
        });
      }

      this.friendReqService.updateFriendReqStatus(
        String(payload.requestId),
        FriendReqStatus.ACCEPTED,
      );

      // add friend id into sender account;
      await this.userService.addFriend(
        String(findReqest.sender_id),
        String(findReqest.receiver_id),
      );

      // add friend id into receiver account;
      await this.userService.addFriend(
        String(findReqest.receiver_id),
        String(findReqest.sender_id),
      );

      // sentFriendRequests remove from sender;
      await this.userService.removeSentFriendReq(
        String(findReqest.sender_id),
        payload.requestId,
      );

      // receviedFriendRequests remove from receiver;
      await this.userService.removeReceviedFriendReq(
        String(findReqest.receiver_id),
        payload.requestId,
      );

      // console.log('result: ', result);
    } catch (error) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async friendReqRejected(
    client: Socket,
    server: Server,
    payload: { requestId: string },
  ) {
    try {
      const sockets = await server.fetchSockets();

      const findReqest = await this.friendReqService.findById(
        payload.requestId,
      );

      if (!findReqest) {
        client.emit('message', {
          status: 400,
          message: `Friend Request do not found!`,
        });
        return;
      }

      const findSenderSocket = await this.redis.hget(
        `sessions:${findReqest.sender_id}`,
        'socket_id',
      );

      // console.log('findSenderSocket: ', findSenderSocket);

      const liveUser = sockets.filter((sck) => sck.id === findSenderSocket);

      const findUser = await this.userService.findById(client.data.user);

      if (!findUser || !findUser.data) {
        client.disconnect();
        throw new UnauthorizedException('User do not found!');
      }

      if (liveUser && liveUser.length > 0) {
        server.to(String(findSenderSocket)).emit('message', {
          status: 200,
          message: `Friend request rejected by "${findUser.data.first_name + ' ' + findUser.data.last_name}"`,
        });
      } else {
        // sender is not live
        client.emit('message', {
          status: 200,
          message: `${findUser.data.first_name + ' ' + findUser.data.last_name} rejected you request!`,
        });
      }

      this.friendReqService.updateFriendReqStatus(
        String(payload.requestId),
        FriendReqStatus.REJECTED,
      );

      // sentFriendRequests remove from sender;
      await this.userService.removeSentFriendReq(
        String(findReqest.sender_id),
        payload.requestId,
      );

      // receviedFriendRequests remove from receiver;
      await this.userService.removeReceviedFriendReq(
        String(findReqest.receiver_id),
        payload.requestId,
      );
    } catch (error) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }
}
