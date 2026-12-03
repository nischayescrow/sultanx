import { forwardRef, Inject, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { UserService } from '../user/user.service';
import { RemoteConfigService } from '../config/config.service';
import { blankArtView, starterArt } from '../config/keys/starter.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { defaultSubTierForRank } from '../player-rank-state/types/player-rank-state.type';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewService } from '../crew/crew.service';
import { FriendCard } from './types/friends.types';
import { UserWithEqpInvDocType } from '../user/types/user.type';
import {
  frameOrStarter,
  photoOrStarter,
} from '@/modules/catalog/starter-identity';

/** Batch mini-profiles for the Friends suite lists (M10). */
@Injectable()
export class FriendCardService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    @Inject(forwardRef(() => PlayerRankStateService))
    private readonly rankState: PlayerRankStateService,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMembers: CrewMemberService,
    @Inject(forwardRef(() => CrewService))
    private readonly crews: CrewService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  /** BF11: the `starter` placeholder art (defaults when config can't be read). */
  private starterConfig() {
    let config: RemoteConfigService | null = null;
    try {
      config =
        this.moduleRef?.get(RemoteConfigService, { strict: false }) ?? null;
    } catch {
      config = null;
    }
    return starterArt(config);
  }

  /**
   * Cards keyed by Mongo user id, in the viewer's language. Ids with no
   * account are left out.
   */
  async cards(
    viewerId: string,
    userIds: string[],
  ): Promise<Map<string, { card: FriendCard; raw: UserWithEqpInvDocType }>> {
    const ids = [...new Set(userIds)];
    const out = new Map<
      string,
      { card: FriendCard; raw: UserWithEqpInvDocType }
    >();
    if (ids.length === 0) return out;

    const lang = await this.gameSettings.getUserLang(viewerId);
    const [profiles, tags, subTiers, renamed, starter] = await Promise.all([
      this.users.getProfilesByMongoUserId(ids, lang),
      this.crewTags(ids),
      this.subTiers(ids),
      this.users.recentRenames(ids, new Date()),
      this.starterConfig(),
    ]);
    const blankArt = blankArtView(starter);

    for (const id of ids) {
      const p = profiles.get(id);
      if (!p) continue;
      const tier = subTiers.get(id);
      out.set(id, {
        raw: p,
        card: {
          player_id: p.id,
          username: p.first_name,
          // BF10: -1 = none (0 is a real item); a profile without the UI 2 ids falls back to the legacy ones
          // BF35: photo / frame never empty (PHO-S01 / PFR-S01)
          photo_id: photoOrStarter(p.photo_id ?? p.avatar_id),
          photo_frame_id: frameOrStarter(
            p.photo_frame_id ?? p.equipped_avatarFrame,
          ),
          name_frame_id: p.name_frame_id ?? p.equipped_nameFrame ?? -1,
          // BF11: what a -1 photo / photo frame shows (not an item)
          blank_art: { ...blankArt },
          level: p.level ?? 1,
          rank: {
            rank_id: p.rank_id,
            name: p.rank_text ?? '',
            sub_tier:
              tier && tier.rank === Number(p.rank_id)
                ? tier.subTier
                : defaultSubTierForRank(p.rank_id),
          },
          crew_tag: tags.get(id)?.tag ?? null,
          // Crew #7 (Ashish 2026-12-03): the small emblem beside the tag
          crew_emblem_id: tags.get(id)?.emblemId ?? null,
          renamed: renamed.get(id) ?? null,
        },
      });
    }
    return out;
  }

  /** Each member's crew tag and equipped emblem id (Crew #7). */
  private async crewTags(
    userIds: string[],
  ): Promise<Map<string, { tag: string; emblemId: number | null }>> {
    const members = await this.crewMembers.findByUserIds(userIds);
    const crewIds = [
      ...new Set(members.map((m) => String(m.crewId)).filter(Boolean)),
    ];
    if (crewIds.length === 0) return new Map();
    const crewCards = await this.crews.findCardsByIds(crewIds);
    const byCrew = new Map(crewCards.map((c) => [c.id, c]));
    const out = new Map<string, { tag: string; emblemId: number | null }>();
    for (const m of members) {
      const card = byCrew.get(String(m.crewId));
      if (card?.tag)
        out.set(String(m.userId), {
          tag: card.tag,
          emblemId: card.emblemId ?? null,
        });
    }
    return out;
  }

  /** Current-season rank state (cached per player). */
  private async subTiers(
    userIds: string[],
  ): Promise<Map<string, { rank: number; subTier: number }>> {
    const rows = await Promise.all(
      userIds.map((id) =>
        this.rankState.findByUserAndSeason(id).catch(() => null),
      ),
    );
    const out = new Map<string, { rank: number; subTier: number }>();
    rows.forEach((row, i) => {
      if (row) out.set(userIds[i], { rank: row.rank, subTier: row.subTier });
    });
    return out;
  }
}
