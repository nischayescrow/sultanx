import { Injectable, OnModuleInit } from '@nestjs/common';
import { LocalizedText } from './schema/localizedText.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { Credentials, Translator } from '@translated/lara';

@Injectable()
export class LocalizationService implements OnModuleInit {
  constructor() {}

  private lara: Translator;

  onModuleInit() {
    const credentials = new Credentials(
      process.env.LARA_ACCESS_KEY_ID!,
      process.env.LARA_ACCESS_KEY_SECRET!,
    );

    this.lara = new Translator(credentials);
  }

  async translate(
    fieldName: LocalizedText,
    lang: Language = process.env.DEFAULT_LANGUAGE! as Language,
  ) {
    return fieldName[lang] ?? fieldName[process.env.DEFAULT_LANGUAGE!];
  }

  async translateText(text: string, lang: Language) {
    try {
      if (!lang) return text;

      const result = await this.lara.translate(text, 'en', lang);
      return result.translation ?? text;
    } catch (error: any) {
      console.error('Translation error:', error.message);
      throw error;
    }
  }
}
