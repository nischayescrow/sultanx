import { IsIn } from 'class-validator';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { SELECTABLE_MODES } from '@/modules/config/selected-mode';

/** PLY-01 SELECT (LC-R26). Training is a direct button, never selected. */
export class SelectedModeDto {
  @IsIn(SELECTABLE_MODES)
  mode: GameModeCode;
}
