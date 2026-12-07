import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AppService } from './app.service';
import { Public } from '@/common/decorators/public.decorator';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @SkipThrottle({ short: true, default: true })
  @Get('health')
  @HttpCode(HttpStatus.OK)
  /** Liveness probe for load balancers and ops (no auth, throttling skipped). */
  serverHealthCheck() {
    return {
      status: '✅ DriftGame User API & WebSocket is Healthy.!',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @SkipThrottle({ short: true, default: true })
  @Get('health/ready')
  @HttpCode(HttpStatus.OK)
  /** Readiness probe: 200 only when Mongo and Redis are reachable, else 503. */
  async readinessCheck() {
    const deps = await this.appService.readiness();
    if (!deps.mongo || !deps.redis) {
      throw new ServiceUnavailableException({ status: 'not_ready', ...deps });
    }
    return { status: 'ready', ...deps, timestamp: new Date().toISOString() };
  }

  @Public()
  @Get('greet')
  @HttpCode(HttpStatus.OK)
  /** Returns a localized hello string for the requested language. */
  async greet(@Query('lang') lang: 'en' | 'ar') {
    return this.appService.getHello(lang);
  }
}
