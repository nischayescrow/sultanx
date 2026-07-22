import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Socket } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';
import { SocketGateway } from './socket.gateway';
import { RedisService } from '../redis/redis.service';
import { TokenService } from '../auth/token.service';
import { AuthService } from '../auth/auth.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { SocketStatus } from './enums/socket.enum';

@Injectable()
export class SocketService {
  constructor(
    private readonly clientConfigService: ClientConfigService,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async authenticateClient(client: Socket): Promise<string | null> {
    const token =
      client.handshake?.auth?.token || client.handshake?.headers?.auth;

    console.log(
      'token: ',
      token ? String(token).slice(0, 10) + '...' : 'missing',
    );

    if (!token) {
      client.emit('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
      client.disconnect();
      return null;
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
      return null;
    }

    const isValidSession = await this.authService.verifySession(
      tokenDecoded.session_id,
      tokenDecoded.user_id,
    );

    // console.log('isValidSession: ', isValidSession);

    if (!isValidSession) {
      client.emit('message', {
        status: 401,
        message: 'No active session, please login again!',
      });
      client.disconnect();
      return null;
    }

    return String(tokenDecoded.user_id);
  }

  async registerConnection(client: Socket, userId: string): Promise<void> {
    client.data.user = userId;

    await Promise.all([
      (async () => {
        const oldUserSocket = await this.redisService.hget(
          `sessions:${userId}`,
          'socket_id',
        );

        if (oldUserSocket && oldUserSocket !== client.id) {
          const targetSocketInst =
            this.socketGateway.connectedSockets.get(oldUserSocket);

          if (targetSocketInst) targetSocketInst.disconnect(true);

          console.log('Old socket disconnected: ', oldUserSocket);
        }
      })(),
      this.redisService.hset(`sessions:${userId}`, {
        socket_id: client.id,
        socketStatus: SocketStatus.CONNECTED,
        lastSeen: new Date(Date.now()),
      }),
      this.userService.updateById(userId, {
        liveStatus: UserLiveStatus.ONLINE,
      }),
      this.socketGateway.connectedSockets.set(client.id, client),
      this.socketGateway.socketToUser.set(client.id, userId),
      this.socketGateway.server
        ? this.userService.broadcastUserStatus(
            this.socketGateway.server,
            userId,
          )
        : Promise.resolve(),
    ]);

    console.log(`Client connected:User:${userId} `, 'socketId:', client.id);

    client.emit('message', {
      status: 202,
    });
  }

  async unregisterConnection(client: Socket): Promise<void> {
    const userId =
      client.data.user ?? this.socketGateway.socketToUser.get(client.id);

    if (userId) {
      await Promise.all([
        this.userService.updateById(userId, {
          liveStatus: UserLiveStatus.OFFLINE,
        }),
        this.redisService.hdel(
          `sessions:${userId}`,
          'socket_id',
          'socketStatus',
          'lastSeen',
        ),
      ]);

      console.log(
        `Client disconnected:User:${userId} `,
        'socketId:',
        client.id,
      );
    }

    await Promise.all([
      this.socketGateway.connectedSockets.delete(client.id),
      this.socketGateway.socketToUser.delete(client.id),
      delete client.data.user,
    ]);
  }

  async disconnectByUserId(userId: string): Promise<void> {
    const socketId = await this.redisService.hget(
      `sessions:${userId}`,
      'socket_id',
    );

    if (!socketId) return;

    const targetSocketInst = this.socketGateway.connectedSockets.get(socketId);

    if (targetSocketInst) {
      targetSocketInst.disconnect(true);
    }
  }

  broadcast(event: string, payload: unknown): void {
    if (!this.socketGateway.server) {
      throw new InternalServerErrorException('Socket server do not found!');
    }

    this.socketGateway.server.emit(event, payload);
  }

  async checkUnderMaintainanceStatus(
    client: Socket,
    payload: { version: number },
  ) {
    try {
      const findMaintainanceStatus =
        await this.clientConfigService.findByVersion(
          payload.version,
          client.data.user,
        );

      if (client)
        client.emit('undermaintainance:status', {
          id: String(findMaintainanceStatus.data._id),
          clientBuildVersion: findMaintainanceStatus.data.clientBuildVersion,
          updateRequired: findMaintainanceStatus.data.updateRequired,
          underMaintenance: {
            currentStatus:
              findMaintainanceStatus.data.underMaintenance.currentStatus,
            message: findMaintainanceStatus.data.underMaintenance.message,
            upcomingStatus:
              findMaintainanceStatus.data.underMaintenance.currentStatus,
          },
        });
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async emitUnfriend(user_id: string) {
    try {
      const [userSocketId, userSocketStatus] = await Promise.all([
        this.redisService.hget(`sessions:${user_id}`, 'socket_id'),
        this.redisService.hget(`sessions:${user_id}`, 'socketStatus'),
      ]);

      if (
        userSocketId &&
        userSocketStatus === SocketStatus.CONNECTED &&
        this.socketGateway.server
      ) {
        this.socketGateway.server
          .to(userSocketId)
          .emit('friend:list:update', { friendListUpdated: true });
      }
    } catch (error) {
      console.log(error);
    }
  }
}
