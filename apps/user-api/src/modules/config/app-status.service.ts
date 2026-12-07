import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientConfigService } from '@/modules/client-config/client-config.service';
import type { ClientConfigResType } from '@/modules/client-config/types/client-config.types';
import { ClockService } from '@/modules/clock/clock.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from './config.service';
import {
  localizedMessage,
  MAINTENANCE_WARNING_S,
  type MaintenanceState,
  maintenanceStateAt,
  versionStatus,
} from './app-status';
import type {
  ClientBuildStatus,
  ClientMaintenanceView,
} from './types/client-config-view.types';

/** Legacy socket reply `undermaintainance:status` (shipped client). */
export interface LegacyMaintenanceStatus {
  updateRequired: boolean;
  underMaintenance: boolean;
  message: string;
}

/**
 * Whole-game gates for a client build (P8.2): the version policy (MSV /
 * recommended / latest, MV-R6–R10) and maintenance (MV-R1–R5), merged with
 * the legacy per-build `masterClientBuildConfig` row so admin edits made
 * either way are honoured.
 */
@Injectable()
export class AppStatusService {
  constructor(
    private readonly config: RemoteConfigService,
    // Lazy: client-config → redis → socket → this file is an import cycle.
    @Inject(forwardRef(() => ClientConfigService))
    private readonly clientConfig: ClientConfigService,
    private readonly clock: ClockService,
  ) {}

  async maintenance(at: Date = this.clock.now()): Promise<MaintenanceState> {
    return maintenanceStateAt(await this.config.get('maintenance'), at);
  }

  /** True while maintenance is on (new match tickets are refused). */
  async maintenanceActive(at: Date = this.clock.now()): Promise<boolean> {
    return (await this.maintenance(at)).phase === 'active';
  }

  maintenanceView(
    state: MaintenanceState,
    lang: Language,
  ): ClientMaintenanceView {
    return {
      phase: state.phase,
      kind: state.kind,
      id: state.id,
      start_at: state.start_at,
      eta: state.eta,
      message: localizedMessage(state.message, lang),
      warning_s: MAINTENANCE_WARNING_S,
    };
  }

  /** The `client` block of `GET /config/client?build=` (any build, row or not). */
  async buildStatus(
    build: number,
    lang: Language,
    at: Date = this.clock.now(),
  ): Promise<ClientBuildStatus> {
    const [policy, state, row] = await Promise.all([
      this.config.get('version_policy'),
      this.maintenance(at),
      this.legacyRow(build, lang),
    ]);
    const gate = versionStatus(build, policy);
    const planned = state.phase !== 'none';
    return {
      build,
      update_required: gate.update_required || Boolean(row?.updateRequired),
      update_recommended: gate.update_recommended,
      under_maintenance:
        state.phase === 'active' ||
        Boolean(row?.underMaintenance.currentStatus),
      upcoming_maintenance:
        state.phase === 'scheduled' ||
        state.phase === 'warning' ||
        Boolean(row?.underMaintenance.upcomingStatus),
      message: planned
        ? (localizedMessage(state.message, lang) ?? '')
        : (row?.underMaintenance.message ?? ''),
      msv: policy.msv,
      recommended: policy.recommended,
      latest: policy.latest,
      store_urls: policy.store_urls,
    };
  }

  /**
   * Reply for the legacy socket handshake. Null keeps the old 404 when there
   * is no row for the build and neither the policy nor maintenance applies.
   */
  async legacySocketStatus(
    build: number,
    lang: Language,
  ): Promise<LegacyMaintenanceStatus | null> {
    const at = this.clock.now();
    const [policy, state, row] = await Promise.all([
      this.config.get('version_policy'),
      this.maintenance(at),
      this.legacyRow(build, lang),
    ]);
    const gate = versionStatus(build, policy);
    const active = state.phase === 'active';
    if (!row && !gate.update_required && !active) return null;
    return {
      updateRequired: gate.update_required || Boolean(row?.updateRequired),
      underMaintenance: active || Boolean(row?.underMaintenance.currentStatus),
      message: active
        ? (localizedMessage(state.message, lang) ?? '')
        : (row?.underMaintenance.message ?? ''),
    };
  }

  /** Legacy rows may hold 0/1 instead of booleans; flags are read with Boolean(). */
  private async legacyRow(
    build: number,
    lang: Language,
  ): Promise<ClientConfigResType | null> {
    try {
      return (await this.clientConfig.findByVersion(build, '', lang)).data;
    } catch (err) {
      if (err instanceof NotFoundException) return null;
      throw err;
    }
  }
}
