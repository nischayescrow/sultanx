import { Injectable, OnModuleInit } from '@nestjs/common';
import { LocalizedText } from './schema/localizedText.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { Credentials, Translator } from '@translated/lara';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class LocalizationService implements OnModuleInit {
  constructor(private readonly i18n: I18nService) {}

  private lara: Translator;

  onModuleInit() {
    const credentials = new Credentials(
      process.env.LARA_ACCESS_KEY_ID!,
      process.env.LARA_ACCESS_KEY_SECRET!,
    );

    this.lara = new Translator(credentials);
  }

  async translate(fieldName: LocalizedText, lang: Language) {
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

  async translateByI18(
    key: string,
    lang: Language,
    args?: Record<string, any>,
  ) {
    return await this.i18n.translate(key, {
      lang,
      args,
    });
  }
}
