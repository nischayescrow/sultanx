import { Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';

@Injectable()
export class LocalizationService {
  constructor(private readonly i18n: I18nService) {}

  async translate(
    key: string,
    lang: string = process.env.DEFAULT_LANGUAGE!,
    args?: any,
  ): Promise<string> {
    return this.i18n.t(key, {
      lang,
      args,
    });
  }
}
