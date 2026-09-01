import {
  IsMongoId,
  IsNotEmpty,
  IsNumberString,
  Matches,
} from 'class-validator';

export class FriendRequestSendDto {
  @IsNotEmpty()
  @Matches(/^\d{10}$/, { message: 'receiver_id must be a 10-digit playerId' })
  receiver_id: string;
}

export class FriendRequestRespondDto {
  @IsNotEmpty()
  @IsMongoId()
  requestId: string;
}

export class UnderMaintenanceStatusDto {
  @IsNotEmpty()
  @IsNumberString()
  version: string;
}

export class PlateAuctionSubscribeDto {
  @IsNotEmpty()
  @IsMongoId()
  auctionId: string;
}
