import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { Language } from '@/types/common.type';
import { LocalizationService } from './localization.service';

@Controller('localization')
export class LocalizationController {
  constructor(private readonly localizationService: LocalizationService) {}

  @Get('translate')
  @HttpCode(HttpStatus.OK)
  getTranslated(@Query('text') text: string) {
    return this.localizationService.translateText(text, Language.ARABIC);
  }
}
