import { SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { validateSocketPayload } from '../socket/socket-payload.util';
import { CrewChatService } from './crew-chat.service';
import { CrewChatSendDto } from './dto/crew-chat.dto';

/**
 * Crew Chat events on the shared `/socket` namespace. Auth, presence and
 * CORS are set up by `SocketGateway`; this gateway only adds handlers.
 */
@WebSocketGateway({ namespace: '/socket' })
export class CrewChatGateway {
  constructor(private readonly crewChat: CrewChatService) {}

  /** Send text or an equipped sticker. The ack carries the stored message. */
  @SubscribeMessage('crew:chat:send')
  async send(client: Socket, payload: unknown) {
    const userId = (client.data as { user?: string } | undefined)?.user;
    if (!userId) return { ok: false, status: 401 };

    const dto = await validateSocketPayload(client, CrewChatSendDto, payload);
    if (!dto) return { ok: false, status: 400 };

    return this.crewChat.send(userId, dto);
  }
}
