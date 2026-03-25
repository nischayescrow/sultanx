import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { AppService } from './app.service';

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
}
