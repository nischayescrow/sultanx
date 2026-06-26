import { Injectable, OnModuleInit } from '@nestjs/common';
import { LocalizedText } from './schema/localizedText.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class LocalizationService {
  constructor(private readonly i18n: I18nService) {}

  translate(field: LocalizedText, lang: Language): string | undefined {
    if (!field) return;
    else {
      return field[lang] ?? field[process.env.DEFAULT_LANGUAGE!];
    }
  }

  async translateByI18(
    key: string,
    lang: Language,
    args?: Record<string, any>,
  ): Promise<string> {
    const translated: string = await this.i18n.translate(key, {
      lang,
      args,
    });

    return translated ?? '';
  }
}

export function localizeFields<T>(
  doc: any,
  fields: string[],
  lang: keyof LocalizedText,
): T {
  const result = { ...doc };

  for (const field of fields) {
    if (result[field]) {
      result[field] = result[field][lang] ?? result[field].en;
    }
  }

  return result;
}
