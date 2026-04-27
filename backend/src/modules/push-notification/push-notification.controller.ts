import { Controller, Post, Query } from '@nestjs/common';
import { PushNotificationService } from './push-notification.service';

@Controller('push-notification')
export class PushNotificationController {
  constructor(
    private readonly pushNotificationService: PushNotificationService,
  ) {}

  @Post('sent/user/:id')
  async sentPushNotification(@Query('id') id: string) {
    return await this.pushNotificationService.sendToUser(
      id,
      'Drift Game Notification',
      'This is testing push notification',
      {
        ok: true,
      },
    );
  }
}
