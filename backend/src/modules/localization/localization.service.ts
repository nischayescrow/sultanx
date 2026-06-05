import { Injectable, OnModuleInit } from '@nestjs/common';
import { LocalizedText } from './schema/localizedText.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class LocalizationService {
  constructor() {}

  async translate(
    fieldName: LocalizedText,
    lang: Language = process.env.DEFAULT_LANGUAGE! as Language,
  ) {
    return fieldName[lang] ?? fieldName[process.env.DEFAULT_LANGUAGE!];
  }
}
