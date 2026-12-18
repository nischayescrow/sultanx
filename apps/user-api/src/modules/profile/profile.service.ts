import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import { blankArtView, starterArt } from '../config/keys/starter.schema';
import { CrewService } from '../crew/crew.service';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { FriendsService } from '../friend-req/friends.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import type { ProfileMatchRow } from '../match-player-data/types/match-player-data.types';
import { GarageEquipService } from '../player-inventory/garage-equip.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { levelProgress } from '../playerlevel/level-curve';
import { UserAccStatus } from '../user/schemas/user.schema';
import { UserService } from '../user/user.service';
import { WalletService } from '../wallet/wallet.service';
import {
  HISTORY_LIMIT,
  computeModeStats,
  toClubSessions,
  toHistoryRow,
} from './profile-stats';
import {
  PROFILE_MODE_IDENTITY,
  ProfileHistoryMode,
  ProfileHistoryView,
  ProfileStatsMode,
  ProfileStatsView,
  ProfileView,
} from './types/profile.types';
import { PlayerBlockService } from '../player-block/player-block.service';
import { isBlockedUsername } from '../auth/username.util';
import { RenameCardStack } from '../rename-card/rename-card-stack.service';
import {
  frameOrStarter,
  photoOrStarter,
} from '@/modules/catalog/starter-identity';

/** SOC-04: unknown, malformed, suspended or deleted ids all read 'Profile unavailable'. */
export const PROFILE_UNAVAILABLE = 'PROFILE_UNAVAILABLE';

/** The deprecated legacy history route stays owner-only; others read `/profile/:playerId/history`. */
export const HISTORY_OWNER_ONLY = 'HISTORY_OWNER_ONLY';

/** Username length (Garage #10 / INV-07 live checks: 3–16 characters; M16). */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 16;
/** Garage #10: letters (Arabic script included), numbers or _ (no spaces; M16). */
export const USERNAME_PATTERN = /^[\p{L}\p{M}\p{N}_]+$/u;

export const USERNAME_INVALID = 'USERNAME_INVALID';
export const USERNAME_UNCHANGED = 'USERNAME_UNCHANGED';
export const USERNAME_TAKEN = 'USERNAME_TAKEN';
/** Chat System #9: the name holds a word on the strong-word list (`chat_filter`). */
export const USERNAME_BLOCKED = 'USERNAME_BLOCKED';
export const NO_RENAME_CARD = 'NO_RENAME_CARD';
export const NAME_NOT_SAVED = 'NAME_NOT_SAVED';
export const NAME_SWITCH_COOLDOWN = 'NAME_SWITCH_COOLDOWN';
/** My names: the active name + 4 saved (Authentication #22). */
export const MY_NAMES_SAVED = 4;
/** Free switch once every 7 days (Authentication #23). */
export const NAME_SWITCH_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/** `GET /profile/names` (INV-07 My names; M16). */
export interface MyNamesView {
  active: string;
  saved: string[];
  nextFreeSwitchAt: string | null;
  canSwitch: boolean;
  rename_cards: number;
}

/** `GET /profile/names/available` (INV-07 live check, Garage #10; M16). */
export interface NameAvailabilityView {
  /** The name as Rename would store it (trimmed). */
  username: string;
  available: boolean;
  /** Why not: USERNAME_UNCHANGED, USERNAME_INVALID, USERNAME_BLOCKED or USERNAME_TAKEN; null when available. */
  code: string | null;
}

/** The typed name as stored: trimmed, inner runs of spaces made one. */
export function normaliseUsername(raw: string): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ');
}

/** Whether a (normalised) name follows the STO-27 rules. */
export function isValidUsername(name: string): boolean {
  const n = [...name].length;
  return n >= USERNAME_MIN && n <= USERNAME_MAX && USERNAME_PATTERN.test(name);
}

/**
 * Profile read model (M09, Player Profile + Stats & History): one shape for the
 * Mini-Card, own and other profiles, Statistics and Match History. Everything
 * comes from the server's own records; the client sends only ids and filters.
 */
@Injectable()
export class ProfileService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    private readonly assets: AssetDataService,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMembers: CrewMemberService,
    @Inject(forwardRef(() => CrewService))
    private readonly crews: CrewService,
    @Inject(forwardRef(() => PlayerRankStateService))
    private readonly rankState: PlayerRankStateService,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matches: MatchPlayerDataService,
    private readonly gameModes: GamemodeService,
    private readonly gameSettings: GameSettingService,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly blocks: PlayerBlockService,
    @Inject(forwardRef(() => FriendsService))
    private readonly friends: FriendsService,
    private readonly renameCardStack: RenameCardStack,
    @Inject(forwardRef(() => GarageEquipService))
    private readonly garage: GarageEquipService,
  ) {}

  /** Mongo id of an active, visible Captain with this 10-digit Player ID, else SOC-04. */
  async resolvePlayer(playerId: string): Promise<string> {
    if (!/^\d{10}$/.test(playerId ?? '')) throw this.unavailable();
    const found = await this.users.findStatusByPlayerId(playerId);
    if (!found || found.accStatus !== UserAccStatus.ACTIVE) {
      throw this.unavailable();
    }
    return found.id;
  }

  /** `GET /profile/:playerId`: the read model; balances and Rename Cards only on your own profile. */
  async getProfile(
    viewerId: string,
    playerId: string,
  ): Promise<{ data: ProfileView }> {
    const userId = await this.resolvePlayer(playerId);
    const isSelf = userId === viewerId;
    // A Captain who blocked you shows 'Profile unavailable' (Profile #13, Friend R25; M10).
    if (!isSelf && (await this.blocks.isBlockedBy(viewerId, userId))) {
      throw this.unavailable();
    }

    const [user, invRead, lang] = await Promise.all([
      this.users.findLeanById(userId),
      this.inventory.findByUserIdMongoDoc(userId).catch(() => null),
      this.gameSettings.getUserLang(viewerId),
    ]);
    if (!user?.playerId) throw this.unavailable();
    // BF53 · TC-387: a lapsed VIP Title / Name Frame reverts before it shows
    // (Garage #8), here as in the Garage; the Lobby chip reads this profile.
    const inv = invRead
      ? await this.garage.applyVipLapse(userId, invRead).catch(() => invRead)
      : invRead;

    const titleId = inv?.eqpTitle ?? null;
    const [
      titles,
      crew,
      rankView,
      fortune,
      renameCards,
      relation,
      renamed,
      plate,
      starter,
    ] = await Promise.all([
      titleId != null
        ? this.assets.fetchAssets(
            [{ assetType: AssetType.PLAYER_TITLE, assetId: titleId }],
            lang,
          )
        : Promise.resolve(null),
      this.crewOf(userId),
      this.rankState.getClientViewForUser(userId, viewerId),
      this.wallet.getFortune(userId),
      isSelf ? this.renameCards(userId) : Promise.resolve(null),
      // SOC-01 Add friend button (Friend R10): the viewer's relation to this Captain
      isSelf
        ? Promise.resolve(null)
        : this.friends.relationTo(viewerId, userId),
      // Profile #19 ↺ (M21)
      this.users.recentRenames([userId], this.clock.now()),
      // Profile #7: the plate on that car (Kanak 2026-11-24: another Captain's car showed the viewer's number)
      this.garage.selectedPlate(userId, inv).catch(() => null),
      // BF11: the placeholder a -1 photo / photo frame shows (Garage › Starter Loadout)
      starterArt(this.config),
    ]);

    const titleName = titles ? [...titles.values()][0]?.assetName : undefined;
    const rankNo = rankView.player.rank;
    const rankName = (no: number) =>
      rankView.ranks.find((r) => Number(r.rank) === no)?.displayName ?? '';
    // Lower number = higher rank (Sultan X = 1); Sultan X has no next rank.
    const nextNo = rankView.ranks.some((r) => Number(r.rank) === rankNo - 1)
      ? rankNo - 1
      : null;
    const lvl = levelProgress(user.level, user.totalXp);

    return {
      data: {
        player_id: user.playerId,
        username: user.firstName,
        is_self: isSelf,
        character_id: inv?.eqpCharacter ?? null,
        // BF35: photo / frame are never empty: an empty read is PHO-S01 / PFR-S01 (0 is a real item: photo 0, PFR-001)
        photo_id: photoOrStarter(inv?.eqpAvatar),
        photo_frame_id: frameOrStarter(inv?.eqpAvatarFrame),
        name_frame_id: inv?.eqpNameFrame ?? -1,
        blank_art: blankArtView(starter),
        title:
          titleId != null
            ? {
                id: titleId,
                name: typeof titleName === 'string' ? titleName : '',
              }
            : null,
        crew,
        level: {
          level: lvl.level,
          level_target: lvl.levelTarget,
          total_xp: user.totalXp ?? 0,
          current_base_xp: lvl.currentBaseXp,
          fill: lvl.fill,
          is_max_level: lvl.isMaxLevel,
        },
        rank: {
          rank_id: rankNo,
          name: rankName(rankNo),
          sub_tier: rankView.player.subTier,
          next_rank_id: nextNo,
          next_name: nextNo != null ? rankName(nextNo) : null,
        },
        fortune,
        balances: isSelf
          ? { rc: user.totalRc ?? 0, rg: user.totalRg ?? 0 }
          : null,
        rename_cards: renameCards,
        car: {
          car_id: inv?.eqpCar ?? null,
          skin_id: inv?.eqpGlobalSkin ?? null,
          plate: plate
            ? {
                display: plate.display,
                country: plate.country,
                is_default: plate.isDefault,
              }
            : null,
        },
        live_status: user.liveStatus,
        relation,
        renamed: renamed.get(userId) ?? null,
      },
    };
  }

  /**
   * Rename Cards held (SOC-02a Aa badge, INV-07, STO-27): the RNC-001 stack on
   * the player inventory, the one count (Maulik §38/§40, M21). The starter
   * card, Level 12 / Battle Pass / prize grants, STO-27 packs, Support and
   * the moderation card add to it; each rename takes one.
   */
  async renameCards(userId: string): Promise<number> {
    return this.renameCardStack.count(userId);
  }

  /**
   * `POST /profile/rename` (STO-27, Authentication #17–18): one Rename Card
   * changes the Username, no cooldown. The name must differ from the current
   * one (checked first: a generated `Guest#…` name fails the rules), follow
   * the rules, pass the strong-word list (Chat System #9: USERNAME_BLOCKED,
   * no card used) and be free: nobody else holds it now (ignoring case) and
   * it isn't another player's old name. Returns the client user payload (as
   * `PATCH /user/update`) plus the Rename Cards left.
   */
  async rename(userId: string, raw: string) {
    const name = normaliseUsername(raw);
    const user = await this.users.findLeanById(userId);
    if (!user) throw this.unavailable();
    if (user.firstName === name) {
      throw new BadRequestException({
        code: USERNAME_UNCHANGED,
        message: 'That is already your username.',
      });
    }
    if (!isValidUsername(name)) {
      throw new BadRequestException({
        code: USERNAME_INVALID,
        message: `Use ${USERNAME_MIN}–${USERNAME_MAX} letters, numbers, _ or Arabic.`,
      });
    }
    // Chat System #9: before the card is touched, so a blocked name never uses one.
    if (await this.isNameBlocked(name)) {
      throw new BadRequestException({
        code: USERNAME_BLOCKED,
        message: "This name isn't allowed. Try another one.",
      });
    }
    if (await this.users.isUsernameTakenBy(name, userId)) {
      throw new ConflictException({
        code: USERNAME_TAKEN,
        message: 'This username is taken. Try another one.',
      });
    }
    // The card goes first (atomic: two renames on one card → one wins); a
    // failed name write gives it back.
    const ref = `rename:${userId}:${new Types.ObjectId().toHexString()}`;
    if (!(await this.renameCardStack.spend(userId, ref))) {
      throw new ConflictException({
        code: NO_RENAME_CARD,
        message: 'You have no Rename Cards left.',
      });
    }
    let res: Awaited<ReturnType<UserService['renameUser']>>;
    try {
      res = await this.nameWrite(() =>
        this.users.renameUser(userId, user.firstName, name),
      );
    } catch (error) {
      await this.renameCardStack.undo(ref);
      throw error;
    }
    const renameCards = await this.renameCards(userId);
    return { ...res, data: { ...res.data, rename_cards: renameCards } };
  }

  /**
   * `GET /profile/names/available` (Garage #10, INV-07 "Checking… → ✓ Available /
   * Taken"): the checks of `rename` in its order — same name, the rules, the
   * strong-word list, held by another Captain now or another Captain's old name — without the card check
   * and without writing anything. Rename checks again (a name can go between).
   */
  async nameAvailability(
    userId: string,
    raw: string,
  ): Promise<{ data: NameAvailabilityView }> {
    const name = normaliseUsername(raw);
    const user = await this.users.findLeanById(userId);
    if (!user) throw this.unavailable();
    const view = (code: string | null) => ({
      data: { username: name, available: code === null, code },
    });
    if (user.firstName === name) return view(USERNAME_UNCHANGED);
    if (!isValidUsername(name)) return view(USERNAME_INVALID);
    if (await this.isNameBlocked(name)) return view(USERNAME_BLOCKED);
    if (await this.users.isUsernameTakenBy(name, userId))
      return view(USERNAME_TAKEN);
    return view(null);
  }

  /**
   * `GET /profile/names` (INV-07 My names, Auth #22-24): the active name +
   * up to 4 saved names (newest first; a 6th pushes the oldest off the list,
   * it stays reserved), and when the next free switch is allowed.
   */
  async myNames(userId: string): Promise<{ data: MyNamesView }> {
    const user = await this.users.findLeanById(userId);
    if (!user) throw this.unavailable();
    const [rows, lastSwitch, renameCards] = await Promise.all([
      this.users.nameHistory(userId),
      this.users.lastNameSwitchAt(userId),
      this.renameCards(userId),
    ]);
    const active = user.firstName ?? '';
    const seen = new Set([active.toLowerCase()]);
    const saved: string[] = [];
    const lists = await this.config.get('chat_filter');
    for (const row of rows) {
      // A name removed by moderation (M21, ADM-18b) never returns to My names.
      if (row.kind === 'removed') continue;
      const key = (row.name ?? '').toLowerCase();
      if (!key || seen.has(key)) continue;
      // Chat System #9: an older name that holds a strong word (set before the
      // check existed) is not offered for a free switch; it stays reserved.
      if (isBlockedUsername(lists, row.name)) continue;
      seen.add(key);
      saved.push(row.name);
      if (saved.length >= MY_NAMES_SAVED) break;
    }
    const next = lastSwitch
      ? new Date(new Date(lastSwitch).getTime() + NAME_SWITCH_COOLDOWN_MS)
      : null;
    const now = this.clock.now();
    return {
      data: {
        active,
        saved,
        nextFreeSwitchAt: next && next > now ? next.toISOString() : null,
        canSwitch: !next || next <= now,
        rename_cards: renameCards,
      },
    };
  }

  /**
   * `POST /profile/names/switch` (Auth #23): make a saved name active again,
   * free, once every 7 days (server cooldown from the last switch). A Rename
   * Card is not used and not limited by this. An old name that holds a strong
   * word (Chat System #9) is refused with USERNAME_BLOCKED.
   */
  async switchName(userId: string, raw: string) {
    const name = normaliseUsername(raw);
    const { data } = await this.myNames(userId);
    if (data.active.toLowerCase() === name.toLowerCase()) {
      throw new BadRequestException({
        code: USERNAME_UNCHANGED,
        message: 'That is already your username.',
      });
    }
    // Chat System #9: asking for an old name that holds a strong word is refused
    // outright (not just hidden from the list): no switch, nothing written.
    if (await this.isNameBlocked(name)) {
      throw new BadRequestException({
        code: USERNAME_BLOCKED,
        message: "This name isn't allowed. Try another one.",
      });
    }
    const pick = data.saved.find((n) => n.toLowerCase() === name.toLowerCase());
    if (!pick) {
      throw new BadRequestException({
        code: NAME_NOT_SAVED,
        message: 'That name is not in My names.',
      });
    }
    if (!data.canSwitch) {
      throw new ConflictException({
        code: NAME_SWITCH_COOLDOWN,
        message: 'You can switch names once every 7 days.',
        nextFreeSwitchAt: data.nextFreeSwitchAt,
      });
    }
    if (await this.users.isUsernameTakenBy(pick, userId)) {
      throw new ConflictException({
        code: USERNAME_TAKEN,
        message: 'This username is taken. Try another one.',
      });
    }
    const res = await this.nameWrite(() =>
      this.users.switchUsername(userId, data.active, pick),
    );
    const names = await this.myNames(userId);
    return { ...res, data: { ...res.data, my_names: names.data } };
  }

  /** Chat System #9: the typed name holds a word on the `chat_filter` strong-word list. */
  private async isNameBlocked(name: string): Promise<boolean> {
    return isBlockedUsername(await this.config.get('chat_filter'), name);
  }

  /**
   * M21: the unique Username index settles two Captains taking one name at
   * the same moment; the loser gets the normal "taken" answer.
   */
  private async nameWrite<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if ((error as { code?: number } | null)?.code === 11000) {
        throw new ConflictException({
          code: USERNAME_TAKEN,
          message: 'This username is taken. Try another one.',
        });
      }
      throw error;
    }
  }

  /** `GET /profile/:playerId/stats`: public, read-only, ranked (matchmaking) matches only. */
  async getStats(
    playerId: string,
    mode: ProfileStatsMode,
    season?: string,
  ): Promise<{ data: ProfileStatsView }> {
    const userId = await this.resolvePlayer(playerId);
    const other: ProfileStatsMode = mode === 'duel' ? 'elimination' : 'duel';
    const [gameModeId, otherModeId, calendar] = await Promise.all([
      this.gameModeId(mode),
      this.gameModeId(other),
      this.config.getActive('season_calendar'),
    ]);
    const seasonId = season && season !== 'all' ? Number(season) : null;
    const seasons = calendar.payload.seasons;

    const [all, otherRows] = await Promise.all([
      this.matches.findProfileRows(userId, gameModeId, {
        rooms: 'matchmaking',
      }),
      this.matches.findProfileRows(userId, otherModeId, {
        rooms: 'matchmaking',
      }),
    ]);
    let period: ProfileMatchRow[] = all;
    if (seasonId != null) {
      const { start, end } = this.clock.seasonBounds(seasonId, seasons);
      period = all.filter((row) => {
        const at = new Date(row.createdAt).getTime();
        return at >= start.getTime() && at < end.getTime();
      });
    }

    // SOC-06d season list: the current season, then every past season with a ranked match (either mode), newest first
    const current = this.clock.seasonIndex(seasons);
    const played = new Set<number>(current > 0 ? [current] : []);
    for (const row of [...all, ...otherRows]) {
      const id = this.clock.seasonIndex(seasons, new Date(row.createdAt));
      if (id > 0 && id <= current) played.add(id);
    }

    return {
      data: {
        ...computeModeStats(mode, seasonId, period, all),
        seasons: [...played]
          .sort((a, b) => b - a)
          .map((id) => ({
            season_id: id,
            name: null,
            current: id === current,
          })),
      },
    };
  }

  /** `GET /profile/history`: the caller's own last 50 matches of one mode and source. */
  async getHistory(
    userId: string,
    mode: ProfileHistoryMode,
    source: 'matchmaking' | 'custom' = 'matchmaking',
  ): Promise<{ data: ProfileHistoryView }> {
    const gameModeId = await this.gameModeId(mode);
    const friendly = source === 'custom';

    if (mode === 'club') {
      // Club sessions hold several rows each; read enough rows for 50 sessions.
      const rows = await this.matches.findProfileRows(userId, gameModeId, {
        rooms: source,
        limit: HISTORY_LIMIT * 20,
      });
      return { data: { mode, source, rows: toClubSessions(rows, friendly) } };
    }

    const rows = await this.matches.findProfileRows(userId, gameModeId, {
      rooms: source,
      limit: HISTORY_LIMIT,
    });
    return {
      data: {
        mode,
        source,
        rows: rows.map((row) => toHistoryRow(mode, row, friendly)),
      },
    };
  }

  /**
   * `GET /profile/:playerId/history`: any Captain's last 50 matches, read-only
   * (Stats & History #7: owner from the own profile, any other Captain from
   * that Captain's profile). Same rows as the owner's; a Captain who blocked
   * the viewer reads 'Profile unavailable' (Profile #13).
   */
  async getPlayerHistory(
    viewerId: string,
    playerId: string,
    mode: ProfileHistoryMode,
    source: 'matchmaking' | 'custom' = 'matchmaking',
  ): Promise<{ data: ProfileHistoryView }> {
    const userId = await this.resolvePlayer(playerId);
    if (
      userId !== viewerId &&
      (await this.blocks.isBlockedBy(viewerId, userId))
    ) {
      throw this.unavailable();
    }
    return this.getHistory(userId, mode, source);
  }

  /** Legacy routes that took another player's id for history refuse it (deprecated; use `/profile/:playerId/history`). */
  assertOwnHistory(viewerId: string, targetUserId: string): void {
    if (viewerId !== targetUserId) {
      throw new ForbiddenException({
        code: HISTORY_OWNER_ONLY,
        message: 'Match History is visible to its owner only',
      });
    }
  }

  private async crewOf(userId: string): Promise<ProfileView['crew']> {
    const member = await this.crewMembers.findByUserId(userId);
    if (!member?.crewId) return null;
    const [card] = await this.crews.findCardsByIds([String(member.crewId)]);
    return card
      ? { id: card.id, tag: card.tag, name: card.name, emblemId: card.emblemId }
      : null;
  }

  private async gameModeId(mode: ProfileHistoryMode): Promise<string> {
    const doc = await this.gameModes.findByIdentity(
      PROFILE_MODE_IDENTITY[mode],
      true,
      { _id: 1, identity: 1 },
    );
    return String(doc._id);
  }

  private unavailable(): NotFoundException {
    return new NotFoundException({
      code: PROFILE_UNAVAILABLE,
      message: "Profile unavailable · This profile can't be shown to you.",
    });
  }
}
