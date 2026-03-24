// import { Module } from '@nestjs/common';
// import { MatchHistoryService } from './match-history.service';
// import { MatchHistoryController } from './match-history.controller';
// import { MongooseModule } from '@nestjs/mongoose';
// import {
//   MatchHistory,
//   MatchHistorySchema,
// } from './schemas/match-history.schema';
// import { MatchHistoryRepository } from './repositories/match-history.repository';
// import { GamemodeModule } from '../gamemode/gamemode.module';
// import { UserModule } from '../user/user.module';

// @Module({
//   imports: [
//     MongooseModule.forFeature([
//       { name: MatchHistory.name, schema: MatchHistorySchema },
//     ]),
//     GamemodeModule,
//     UserModule,
//   ],
//   controllers: [MatchHistoryController],
//   providers: [MatchHistoryService, MatchHistoryRepository],
// })
// export class MatchHistoryModule {}
