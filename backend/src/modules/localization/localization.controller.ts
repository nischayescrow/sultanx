import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { LocalizationService } from './localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Controller('localization')
export class LocalizationController {
  constructor(private readonly localizationService: LocalizationService) {}
}
