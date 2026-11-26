import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';

/** The equipped identity + car slots of one inventory (read side only). */
export type EquippedRow = {
  userId: unknown;
  eqpAvatar?: unknown;
  eqpAvatarFrame?: unknown;
  eqpNameFrame?: unknown;
  eqpTitle?: unknown;
  eqpCar?: unknown;
  eqpGlobalSkin?: unknown;
};

/**
 * Post-match result cards (G06): the equipped photo, frames, title and car of
 * every seat, one read (as the M14 ladder rows read them).
 */
@Injectable()
export class MatchIdentityRepository {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async equipped(userIds: string[]): Promise<EquippedRow[]> {
    const ids = userIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return [];
    return (await this.connection
      .collection('player-inventory')
      .find(
        { userId: { $in: ids } },
        {
          projection: {
            userId: 1,
            eqpAvatar: 1,
            eqpAvatarFrame: 1,
            eqpNameFrame: 1,
            eqpTitle: 1,
            eqpCar: 1,
            eqpGlobalSkin: 1,
          },
        },
      )
      .toArray()) as unknown as EquippedRow[];
  }
}
