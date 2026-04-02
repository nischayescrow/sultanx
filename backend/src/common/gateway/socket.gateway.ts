import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import Redis from 'ioredis';
import type { Cache } from 'cache-manager';
import { forwardRef, Inject } from '@nestjs/common';
import { REDIS_CLIENT } from '../../modules/redis/redis.constant';
import { TokenService } from 'src/modules/auth/token.service';
import { AuthService } from 'src/modules/auth/auth.service';
import { SocketService } from 'src/modules/socket/socket.service';
import { FriendReqService } from 'src/modules/friend-req/friend-req.service';
import { UserService } from 'src/modules/user/user.service';
import { UserLiveStatus } from 'src/modules/user/schemas/user.schema';

export enum SocketStatus {
  DISCONNECTED = 'disconnected',
  CONNECTED = 'connected',
}

@WebSocketGateway({
  cors: true,
  namespace: '/socket',
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendService: FriendReqService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  @WebSocketServer()
  server: Server;

  private playerStatusTime: NodeJS.Timeout;

  // <=================== Redis operations ===================>
  async removeSessionFromRedis(client: Socket) {
    if (client) client.disconnect();

    //Clear Redis:userData
    await this.redis.hdel(
      `sessions:${client?.data.user}`,
      'socket_id',
      'socketStatus',
      'lastSeen',
    );

    //Clear Redis:Socket
    await this.redis.del(`sockets:${client?.id}`);

    delete client?.data.user;
  }

  //<=================== Socket Connection methods ===================>
  async handleConnection(client: Socket) {
    try {
      console.log('Connecting to user.....');
      //<================ User Authentication ================>
      const token =
        client.handshake?.auth?.token || client.handshake?.headers?.auth;

      console.log('token: ', token);

      if (!token) {
        client.emit('message', {
          status: 401,
          message: 'Unauthorized request!',
        });
        client.disconnect();
        return;
      }

      const tokenDecoded = await this.tokenService.verifyAccessToken(
        String(token),
      );

      // console.log('tokenDecoded: ', tokenDecoded);

      if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
        client.emit('message', {
          status: 401,
          message: 'Unauthorized request!',
        });
        client.disconnect();
        return;
      }

      const userData = await this.authService.verifySession(
        tokenDecoded.session_id,
        tokenDecoded.user_id,
      );

      // console.log('userData: ', userData);

      if (!userData) {
        client.emit('message', {
          status: 401,
          message: 'No active session, please login again!',
        });
        client.disconnect();
        return;
      }

      client.data.user = userData.user.id;

      // Only one user per session allows if user connect with another socket/session we end old one and start new one
      // const oldUserSocket = await this.redis.hget(
      //   `sessions:${client.data.user}`,
      //   'socket_id',
      // );

      // if (oldUserSocket && oldUserSocket !== client.id) {
      //   const sockets = await this.server.fetchSockets();

      //   const targetSocket = sockets.find((s) => s.id === oldUserSocket);

      //   if (targetSocket) targetSocket.disconnect();
      // }

      // Add user to redis
      await this.redis.hset(`sessions:${client.data.user}`, {
        socket_id: client.id,
        socketStatus: SocketStatus.CONNECTED,
        lastSeen: Date.now(),
      });

      await this.redis.hexpire(
        `sessions:${client.data.user}`,
        15 * 60,
        'FIELDS',
        3,
        'socket_id',
        'socketStatus',
        'lastSeen',
      );

      // Redis:Socket
      await this.redis.set(
        `sockets:${client.id}`,
        client.data.user,
        'EX',
        15 * 60,
      );

      // update user live_status
      await this.userService.updateById(client.data.user, {
        live_status: UserLiveStatus.ONLINE,
      });

      console.log(`Client connected:User:${client.data.user} `, client.id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async handleDisconnect(client: Socket) {
    try {
      console.log('Client disconnected: ', client?.id);
      if (this.playerStatusTime) clearTimeout(this.playerStatusTime);

      // update user socket connecrted as disconnected in redis
      await this.redis.hset(
        `sessions:${client.data.user}`,
        'socketStatus',
        SocketStatus.DISCONNECTED,
      );

      console.log(`Client disconnected:User:${client.data.user} `, client.id);

      // update user live_status
      await this.userService.updateById(client.data.user, {
        live_status: UserLiveStatus.OFFLINE,
      });

      this.playerStatusTime = setTimeout(async () => {
        await this.removeSessionFromRedis(client);
      }, 20000);
    } catch (error) {
      console.log(error);
      client?.disconnect();
    }
  }

  //<=================== Undermaintenance Events ===================>
  @SubscribeMessage('undermaintainance:get-status')
  async checkMaintainanceStatus(client: Socket, payload: { version: number }) {
    await this.socketService.checkUnderMaintainanceStatus(client, payload);
    return { ok: true };
  }

  //<=================== Friend request Events ===================>
  @SubscribeMessage('friend:request:send')
  async sentFriendReq(
    client: Socket,
    payload: { sender_id: string; receiver_id: string },
  ) {
    await this.friendService.sentFriendReq(client, this.server, payload);
    return { ok: true };
  }

  @SubscribeMessage('friend:request:accept')
  async invitationAccepted(client: Socket, payload: { requestId: string }) {
    await this.friendService.friendReqAccepted(client, this.server, payload);
    return { ok: true };
  }

  @SubscribeMessage('friend:request:reject')
  async invitationRejected(client: Socket, payload: { requestId: string }) {
    await this.friendService.friendReqRejected(client, this.server, payload);
    return { ok: true };
  }

  @SubscribeMessage('friend:list:get')
  async getAllFriendList(client: Socket) {
    await this.friendService.getFriendListReq(client);
    return { ok: true };
  }
}
