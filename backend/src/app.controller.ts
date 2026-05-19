import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { AppService } from './app.service';
import { I18n } from 'nestjs-i18n';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @HttpCode(HttpStatus.OK)
  serverHealthCheck() {
    return {
      status: '✅ DriftGame User API & WebSocket is Healthy.!',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('greet')
  @HttpCode(HttpStatus.OK)
  async greet(@Query('lang') lang: 'en' | 'ar') {
    return this.appService.getHello(lang);
  }
}
