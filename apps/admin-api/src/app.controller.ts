import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { AppService } from './app.service';
import { PublicRoute } from './common/access/access.decorators';

@PublicRoute()
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health-check')
  @HttpCode(HttpStatus.OK)
  checkHealth(): object {
    return {
      status: '✅ NestJS Admin API is Healthy.!',
      timestamp: new Date().toISOString(),
    };
  }
}
