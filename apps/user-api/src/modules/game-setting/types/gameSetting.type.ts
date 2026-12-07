import { Types } from 'mongoose';
import {
  Controls,
  GamePlay,
  Graphics,
  Privacy,
  Sound,
} from '../schemas/game-setting.schema';

export interface GameSettDocType {
  id: string;
  user_id: string | Types.ObjectId;
  gameplay: GamePlay;
  controls: Controls;
  graphics: Graphics;
  sound: Sound;
  privacy?: Privacy;
}
