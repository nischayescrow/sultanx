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
import { SocketService } from './socket.service';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';

@WebSocketGateway({
  pingInterval: 8000,
  pingTimeout: 5000,
  cors: true,
  namespace: '/socket',
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendService: FriendReqService,
  ) {}

  @WebSocketServer()
  public server: Server | null = null;

  connectedSockets = new Map<string, Socket>();
  socketToUser = new Map<string, string>();

  async handleConnection(client: Socket) {
    try {
      const userId = await this.socketService.authenticateClient(client);
      if (!userId) return;

      await this.socketService.registerConnection(client, userId);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async handleDisconnect(client: Socket) {
    try {
      await this.socketService.unregisterConnection(client);
    } catch (error) {
      console.log(error);
      client?.disconnect();
    }
  }

  @SubscribeMessage('undermaintainance:get-status')
  async checkMaintainanceStatus(client: Socket, payload: { version: number }) {
    if (!client.data.user) {
      return { ok: true };
    }

    await this.socketService.checkUnderMaintainanceStatus(client, payload);
    return { ok: true };
  }

  @SubscribeMessage('friend:request:send')
  async sentFriendReq(
    client: Socket,
    payload: { sender_id: string; receiver_id: string },
  ) {
    if (this.server) {
      await this.friendService.sentFriendReq(client, this.server, payload);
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
}
