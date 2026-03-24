// import {
//   BadRequestException,
//   forwardRef,
//   Inject,
//   Injectable,
//   NotFoundException,
// } from '@nestjs/common';
// import { InjectModel } from '@nestjs/mongoose';
// import { isObjectIdOrHexString, Model, Types } from 'mongoose';
// import { UserService } from 'src/modules/user/user.service';
// import {
//   MatchHistory,
//   MatchHistoryDocument,
// } from '../schemas/match-history.schema';
// import { CreateMatchHistoryDto } from '../dto/create-match-history.dto';

// @Injectable()
// export class MatchHistoryRepository {
//   constructor(
//     @InjectModel(MatchHistory.name)
//     private matchHistoryModel: Model<MatchHistoryDocument>,
//   ) {}

//   async create(data: CreateMatchHistoryDto): Promise<MatchHistoryDocument> {
//     const match = new this.matchHistoryModel(data);
//     return await match.save();
//   }

//   async findById(id: string): Promise<MatchHistoryDocument | null> {
//     const findSetting = await this.matchHistoryModel.findOne({ _id: id });

//     return findSetting;
//   }

//   async findByRoomId(id: string): Promise<MatchHistoryDocument | null> {
//     const findSetting = await this.matchHistoryModel.findOne({ room_id: id });

//     return findSetting;
//   }

//   async findAll(): Promise<MatchHistoryDocument[]> {
//     return await this.matchHistoryModel.find({});
//   }

//   async update(
//     id: string,
//     data: Partial<MatchHistoryDocument>,
//   ): Promise<MatchHistoryDocument | null> {
//     const findMatch = await this.findById(id);

//     if (!findMatch) {
//       return null;
//     }

//     const updatedGameSettings = await this.matchHistoryModel.findByIdAndUpdate(
//       id,
//       data,
//       { returnDocument: 'after' },
//     );

//     console.log('updatedGameSettings: ', updatedGameSettings);

//     return updatedGameSettings;
//   }

//   async delete(id: string): Promise<MatchHistoryDocument | null> {
//     return await this.matchHistoryModel.findByIdAndDelete(id);
//   }
// }
