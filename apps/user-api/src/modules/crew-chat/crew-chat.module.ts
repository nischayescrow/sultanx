import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CrewChatMessage,
  CrewChatMessageSchema,
} from './schemas/crew-chat-message.schema';
import {
  CrewChatOriginal,
  CrewChatOriginalSchema,
} from './schemas/crew-chat-original.schema';
import { CrewChatRepository } from './repositories/crew-chat.repository';
import { CrewChatService } from './crew-chat.service';
import { CrewChatGateway } from './crew-chat.gateway';
import { CrewChatController } from './crew-chat.controller';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { PlayerBlockModule } from '../player-block/player-block.module';
import { UserModule } from '../user/user.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';
import { SocketModule } from '../socket/socket.module';
import { RemoteConfigModule } from '../config/config.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewChatMessage.name, schema: CrewChatMessageSchema },
      { name: CrewChatOriginal.name, schema: CrewChatOriginalSchema },
    ]),
    forwardRef(() => CrewMemberModule),
    PlayerBlockModule,
    forwardRef(() => UserModule),
    forwardRef(() => GameSettingModule),
    LocalizationModule,
    forwardRef(() => SocketModule),
    RemoteConfigModule,
  ],
  controllers: [CrewChatController],
  providers: [CrewChatService, CrewChatRepository, CrewChatGateway],
  exports: [CrewChatService],
})
export class CrewChatModule {}
