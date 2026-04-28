import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { PushNotificationService } from './push-notification.service';

@Controller('push-notification')
export class PushNotificationController {
  constructor(
    private readonly pushNotificationService: PushNotificationService,
  ) {}

  @Post('send/user/:id')
  @HttpCode(HttpStatus.OK)
  async sentPushNotification(@Param('id') id: string) {
    return await this.pushNotificationService.sendToUser(
      id,
      'Drift Game',
      'This is testing push notification',
      {
        ok: 'true',
      },
    );
  }

  @Post('send/all')
  @HttpCode(HttpStatus.OK)
  async sentPushNotificationToAll() {
    return await this.pushNotificationService.sendToAllUser(
      'Drift Game',
      'This is testing push notification',
      {
        ok: 'true',
      },
    );
  }
}
