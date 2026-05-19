import { Types } from 'mongoose';
import {
  Controls,
  GamePlay,
  Graphics,
  Sound,
} from '../schemas/game-setting.schema';

export interface GameModeDocType {
  id: string;
  user_id: string | Types.ObjectId;
  gameplay: GamePlay;
  controls: Controls;
  graphics: Graphics;
  sound: Sound;
}
