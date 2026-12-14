import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameSettingService } from '../game-setting/game-setting.service';
import { UpdateGameSettingDto } from '../game-setting/dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameControlType,
} from '../game-setting/schemas/game-setting.schema';
import { GameSettDocType } from '../game-setting/types/gameSetting.type';
import { RemoteConfigService } from '../config/config.service';
import { effectiveViewerListDefault } from '../config/keys/account-privacy.schema';
import { HudLayoutDto, UpdateSettingsDto } from './dto/settings.dto';
import { HUD_LAYOUT_V2, type HudLayout, toHudLayoutView } from './hud-layout';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { UserService } from '../user/user.service';
import {
  activeSignInMethods,
  AUDIO_DEFAULTS,
  CONTROL_DEFAULTS,
  effectiveViewerListFlag,
  SettingsView,
  type ViewerListSource,
} from './types/settings.types';

/**
 * M12 Settings sync (SET-04 Audio, SET-05 Controls, SET-06 HUD layout,
 * SET-12 Privacy) on top of the per-user `gameSetting` doc. Graphics, Game FPS and Show FPS are device
 * settings and stay on the client.
 */
@Injectable()
export class SettingsService {
  constructor(
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    private readonly config: RemoteConfigService,
    @Inject(forwardRef(() => UserAuthProviderService))
    private readonly providers: UserAuthProviderService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
  ) {}

  async get(userId: string): Promise<{ data: SettingsView }> {
    const doc = await this.loadOrCreate(userId);
    return { data: await this.toView(doc, userId) };
  }

  /**
   * BF34a NEW-9 (ADM-17b Account panel, Ashish admin audit #10): the
   * Captain's profile-viewer opt-out, read only. Unlike `get`, it never
   * creates the settings doc: a Captain with none shows the default.
   */
  async viewerListStatus(userId: string): Promise<{
    appear_in_viewer_lists: boolean;
    source: ViewerListSource;
  }> {
    let stored: boolean | null | undefined;
    try {
      const doc = (await this.gameSettings.findByUserId(userId)).data;
      stored = doc.privacy?.appearInViewerLists;
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    const [privacy, user] = await Promise.all([
      this.config.get('account_privacy'),
      this.users.findLeanById(userId, { storeCountry: 1 }),
    ]);
    const viewer = effectiveViewerListFlag(
      stored,
      effectiveViewerListDefault(privacy, user?.storeCountry),
    );
    return { appear_in_viewer_lists: viewer.value, source: viewer.source };
  }

  async update(
    userId: string,
    dto: UpdateSettingsDto,
  ): Promise<{ data: SettingsView }> {
    const doc = await this.loadOrCreate(userId);
    const patch = this.toGameSettingPatch(dto);
    if (Object.keys(patch).length > 0) {
      await this.gameSettings.updateById(doc.id!, userId, patch);
    }
    if (dto.hudLayout) {
      // An older copy than the stored one is dropped; the reply carries the
      // stored (newer) layout, which the client adopts. A version 1 copy (a
      // BF44 build) keeps the steering choice this request leaves in place.
      const wheel =
        dto.controls?.steering !== undefined
          ? dto.controls.steering === 'steering_wheel'
          : doc.controls?.gameControlType === GameControlType.STEERING_WHEEL;
      await this.gameSettings.setHudLayout(
        doc.id!,
        userId,
        SettingsService.toHudLayout(dto.hudLayout, new Date(), wheel),
      );
    }
    return this.get(userId);
  }

  /**
   * DTO → stored layout, always version 2 (BF54, one layout per mode). A
   * version 1 copy is copied to every mode once (Saved data #5; `wheel` = the
   * Captain's steering choice). A device clock ahead of the server would
   * otherwise win against every later save from a correct phone, so
   * `updatedAt` is capped at the server's now.
   */
  static toHudLayout(
    dto: HudLayoutDto,
    now = new Date(),
    wheel = false,
  ): HudLayout {
    const sent = new Date(dto.updatedAt);
    const updatedAt = sent.getTime() > now.getTime() ? now : sent;
    const view = toHudLayoutView(
      dto.version === HUD_LAYOUT_V2
        ? { version: dto.version, updatedAt, modes: dto.modes ?? {} }
        : { version: dto.version, updatedAt, items: dto.items ?? [] },
      wheel,
    );
    return {
      version: HUD_LAYOUT_V2,
      updatedAt,
      modes: view?.modes ?? {},
    };
  }

  /** Accounts made before M12 (or a failed signup step) may have no doc yet. */
  private async loadOrCreate(
    userId: string,
  ): Promise<Partial<GameSettDocType>> {
    try {
      return (await this.gameSettings.findByUserId(userId)).data;
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      await this.gameSettings.create(userId, DefaultGameSetting);
      return (await this.gameSettings.findByUserId(userId)).data;
    }
  }

  private async toView(
    doc: Partial<GameSettDocType>,
    userId: string,
  ): Promise<SettingsView> {
    const [privacy, providers, user] = await Promise.all([
      this.config.get('account_privacy'),
      this.providers.findByUserId(userId, { _id: 0, authType: 1, status: 1 }),
      this.users.findLeanById(userId, { storeCountry: 1 }),
    ]);
    // BF24: the market default is the Captain's store country (Profile #17).
    const viewer = effectiveViewerListFlag(
      doc.privacy?.appearInViewerLists,
      effectiveViewerListDefault(privacy, user?.storeCountry),
    );
    const sound = doc.sound;
    const controls = doc.controls;
    return {
      audio: {
        master: sound?.master ?? AUDIO_DEFAULTS.master,
        music: sound?.music ?? AUDIO_DEFAULTS.music,
        sfx: sound?.sfx ?? AUDIO_DEFAULTS.sfx,
        voice: sound?.voice ?? AUDIO_DEFAULTS.voice,
      },
      controls: {
        steering:
          controls?.gameControlType === GameControlType.STEERING_WHEEL
            ? 'steering_wheel'
            : 'tap_buttons',
        sensitivity:
          controls?.steeringSensitivity ?? CONTROL_DEFAULTS.sensitivity,
      },
      privacy: {
        appear_in_viewer_lists: viewer.value,
        source: viewer.source,
      },
      account: { sign_in_methods: activeSignInMethods(providers) },
      hudLayout: toHudLayoutView(
        doc.hudLayout as Partial<HudLayout> | null,
        controls?.gameControlType === GameControlType.STEERING_WHEEL,
      ),
    };
  }

  private toGameSettingPatch(dto: UpdateSettingsDto): UpdateGameSettingDto {
    const patch: UpdateGameSettingDto = {};
    if (dto.audio && Object.keys(dto.audio).length > 0) {
      patch.sound = { ...dto.audio };
    }
    const c = dto.controls;
    if (c) {
      const controls: NonNullable<UpdateGameSettingDto['controls']> = {};
      if (c.steering !== undefined) {
        controls.gameControlType =
          c.steering === 'steering_wheel'
            ? GameControlType.STEERING_WHEEL
            : GameControlType.TAP_BUTTONS;
      }
      if (c.sensitivity !== undefined) {
        controls.steeringSensitivity = c.sensitivity;
      }
      if (Object.keys(controls).length > 0) patch.controls = controls;
    }
    if (dto.privacy?.appear_in_viewer_lists !== undefined) {
      patch.privacy = {
        appearInViewerLists: dto.privacy.appear_in_viewer_lists,
      };
    }
    return patch;
  }
}
