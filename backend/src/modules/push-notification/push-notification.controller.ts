import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { PushNotificationService } from './push-notification.service';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('push-notification')
export class PushNotificationController {
  constructor(
    private readonly pushNotificationService: PushNotificationService,
  ) {}

  @Post('send/user/:id')
  @HttpCode(HttpStatus.OK)
  async sentPushNotification(@Param('id', ParseMongoIdPipe) id: string) {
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
