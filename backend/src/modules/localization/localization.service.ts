import { Injectable, OnModuleInit } from '@nestjs/common';
import { LocalizedText } from './schema/localizedText.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class LocalizationService {
  constructor(private readonly i18n: I18nService) {}

  /** Picks en/ar string from embedded LocalizedText with env default fallback. */
  translate(field: LocalizedText, lang: Language): string {
    if (!field) return '';
    else {
      return field[lang] ?? field[process.env.DEFAULT_LANGUAGE!];
    }
  }

  /** Resolves a nestjs-i18n JSON key for the given language and interpolation args. */
  translateByI18(
    key: string,
    lang: Language,
    args?: Record<string, any>,
  ): string {
    const translated: string = this.i18n.translate(key, {
      lang,
      args,
    });

    return translated ?? '';
  }
}

/** Maps listed document fields from LocalizedText blobs into a single language. */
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
