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
  DriftButtonSide,
  GameControlType,
} from '../game-setting/schemas/game-setting.schema';
import { GameSettDocType } from '../game-setting/types/gameSetting.type';
import { RemoteConfigService } from '../config/config.service';
import { UpdateSettingsDto } from './dto/settings.dto';
import { AccountDataRepository } from './account-data/account-data.repository';
import {
  activeSignInMethods,
  AUDIO_DEFAULTS,
  effectiveViewerListFlag,
  SettingsView,
} from './types/settings.types';

/**
 * M12 Settings sync (SET-04 Audio, SET-05 Controls, SET-12 Privacy) on top of
 * the per-user `gameSetting` doc. Graphics, Game FPS and Show FPS are device
 * settings and stay on the client.
 */
@Injectable()
export class SettingsService {
  constructor(
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    private readonly config: RemoteConfigService,
    private readonly accountData: AccountDataRepository,
  ) {}

  async get(userId: string): Promise<{ data: SettingsView }> {
    const doc = await this.loadOrCreate(userId);
    return { data: await this.toView(doc, userId) };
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
    return this.get(userId);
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
    const [{ viewer_list_default }, providers] = await Promise.all([
      this.config.get('account_privacy'),
      this.accountData.providerTypes(userId),
    ]);
    const viewer = effectiveViewerListFlag(
      doc.privacy?.appearInViewerLists,
      viewer_list_default,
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
        drift_button: controls?.driftButtonSide ?? null,
        sensitivity: controls?.steeringSensitivity ?? null,
      },
      privacy: {
        appear_in_viewer_lists: viewer.value,
        source: viewer.source,
      },
      account: { sign_in_methods: activeSignInMethods(providers) },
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
      if (c.drift_button !== undefined) {
        controls.driftButtonSide =
          c.drift_button === 'left'
            ? DriftButtonSide.LEFT
            : DriftButtonSide.RIGHT;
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
