import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  forwardRef,
  Inject,
  InternalServerErrorException,
} from '@nestjs/common';
import { TokenService } from '@/modules/auth/token.service';
import { AuthService } from '@/modules/auth/auth.service';
import { SocketService } from '@/modules/socket/socket.service';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';
import { UserService } from '@/modules/user/user.service';
import { UserLiveStatus } from '@/modules/user/schemas/user.schema';
import { RedisService } from '@/modules/redis/redis.service';

export enum SocketStatus {
  DISCONNECTED = 'disconnected',
  CONNECTED = 'connected',
}

@WebSocketGateway({
  pingInterval: 8000,
  pingTimeout: 5000,
  cors: true,
  namespace: '/socket',
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendService: FriendReqService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  @WebSocketServer()
  public server: Server | null = null;

  private connectedSockets = new Map<string, Socket>();
  private socketToUser = new Map<string, string>();

  //<=================== Socket Connection methods ===================>
  async handleConnection(client: Socket) {
    try {
      console.log(
        'Connecting to user.....',
        new Date(Date.now()).toLocaleString(),
      );
      //<================ User Authentication ================>
      const token =
        client.handshake?.auth?.token || client.handshake?.headers?.auth;

      console.log('socket-handshak: ', client.handshake?.headers?.auth);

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

      console.log('handleConnection-userData: ', userData);

      if (!userData) {
        client.emit('message', {
          status: 401,
          message: 'No active session, please login again!',
        });
        client.disconnect();
        return;
      }

      client.data.user = String(userData.user._id);

      // Only one socket connection per user allows if user connect with another socket/session we will end old one and start new one
      const oldUserSocket = await this.redisService.hget(
        `sessions:${client.data.user}`,
        'socket_id',
      );

      if (oldUserSocket && oldUserSocket !== client.id) {
        const targetSocketInst = this.connectedSockets.get(oldUserSocket);

        if (targetSocketInst) targetSocketInst.disconnect(true);

        console.log('Old socket disconnected: ', oldUserSocket);
      }

      // Add user to redis
      await this.redisService.hset(`sessions:${client.data.user}`, {
        socket_id: client.id,
        socketStatus: SocketStatus.CONNECTED,
        lastSeen: Date.now(),
      });

      // update user live_status
      await this.userService.updateById(client.data.user, {
        liveStatus: UserLiveStatus.ONLINE,
      });

      //Add socket id into Map
      this.connectedSockets.set(client.id, client);
      this.socketToUser.set(client.id, String(userData.user._id));

      if (this.server) {
        await this.userService.broadcastUserStatus(
          this.server,
          client.data.user,
          userData.user.firstName,
        );
      } else {
        throw new InternalServerErrorException('Socket Server is not live!');
      }

      console.log(
        `Client connected:User:${client.data.user} `,
        client.id,
        'time: ',
        new Date(Date.now()).toLocaleString(),
      );

      client.emit('message', {
        status: 202,
      });
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async handleDisconnect(client: Socket) {
    try {
      const user_id = client.data.user ?? this.socketToUser.get(client.id);

      if (user_id) {
        // update user live_status
        await this.userService.updateById(user_id, {
          liveStatus: UserLiveStatus.OFFLINE,
        });

        //Clear Redis:userData
        await this.redisService.hdel(
          `sessions:${user_id}`,
          'socket_id',
          'socketStatus',
          'lastSeen',
        );

        console.log(`Client disconnected:User:${user_id} `, client.id);
      }

      //Add socket id into Map
      this.connectedSockets.delete(client.id);
      this.socketToUser.delete(client.id);

      delete client.data.user;
    } catch (error) {
      console.log(error);
      client?.disconnect();
    }
  }

  //<=================== Undermaintenance Events ===================>
  @SubscribeMessage('undermaintainance:get-status')
  async checkMaintainanceStatus(client: Socket, payload: { version: number }) {
    console.log(
      'undermaintainance:get-status: called',
      client.data,
      'time: ',
      new Date(Date.now()).toLocaleString(),
    );

    if (!client.data.user) {
      return { ok: true };
    }

    await this.socketService.checkUnderMaintainanceStatus(client, payload);
    return { ok: true };
  }

  //<=================== Friend request Events ===================>
  @SubscribeMessage('friend:request:send')
  async sentFriendReq(
    client: Socket,
    payload: { sender_id: string; receiver_id: string },
  ) {
    console.log('sentFriendReq triggered!!');
    if (this.server) {
      console.log('sentFriendReq entered!!');
      await this.friendService.sentFriendReq(client, this.server, payload);
    } else {
      throw new InternalServerErrorException('Socket server do not found!');
    }
    return { ok: true };
  }

  @SubscribeMessage('friend:request:accept')
  async invitationAccepted(client: Socket, payload: { requestId: string }) {
    if (this.server) {
      await this.friendService.friendReqAccepted(client, this.server, payload);
    } else {
      throw new InternalServerErrorException('Socket server do not found!');
    }
    return { ok: true };
  }

  @SubscribeMessage('friend:request:reject')
  async invitationRejected(client: Socket, payload: { requestId: string }) {
    if (this.server) {
      await this.friendService.friendReqRejected(client, this.server, payload);
    } else {
      throw new InternalServerErrorException('Socket server do not found!');
    }
    return { ok: true };
  }

  @SubscribeMessage('friend:list:get')
  async getAllFriendList(client: Socket) {
    await this.friendService.getFriendListReq(client);
    return { ok: true };
  }

  //<=================== Friend request Events ===================>
  @SubscribeMessage('user:status')
  async getUserLiveStatus(client: Socket, payload: { users: string[] }) {
    try {
      if (!this.server) {
        throw new InternalServerErrorException(
          'Socket io server not running!!',
        );
      }

      if (!payload || !payload.users || payload.users.length === 0) {
        client.emit('message', {
          status: 400,
          message: 'Users ids do not received!',
        });
      }

      const response: { user_id: string; live_status: UserLiveStatus }[] = [];

      await Promise.all(
        payload.users.map(async (usr) => {
          const getUserLiveStatusData =
            await this.userService.getUserLiveStatus(usr);

          if (
            getUserLiveStatusData.live_status &&
            getUserLiveStatusData.socket_id
          ) {
            const sockets = await client.nsp.fetchSockets();
            const isConnected = sockets.some(
              (s) => s.id === getUserLiveStatusData.socket_id,
            );

            // console.log('isConnected: ', isConnected);

            if (!isConnected) {
              // update user live_status
              await this.userService.updateById(usr, {
                liveStatus: UserLiveStatus.OFFLINE,
              });

              //Clear Redis:userData
              await this.redisService.hdel(
                `sessions:${usr}`,
                'socket_id',
                'socketStatus',
                'lastSeen',
              );

              response.push({
                user_id: usr,
                live_status: UserLiveStatus.OFFLINE,
              });
            } else {
              response.push({
                user_id: usr,
                live_status: getUserLiveStatusData.live_status,
              });
            }
          } else {
            response.push({
              user_id: usr,
              live_status: UserLiveStatus.OFFLINE,
            });
          }
        }),
      );

      client.emit('user:status:response', { data: response });
    } catch (error: any) {
      console.log(error);
      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }

    return { ok: true };
  }
}
