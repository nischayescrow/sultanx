import { Injectable, NotFoundException } from '@nestjs/common';
import { UserService } from '../user/user.service';
import * as admin from 'firebase-admin';

@Injectable()
export class PushNotificationService {
  constructor(private readonly userService: UserService) {}

  /** Sends a Firebase push to one user after resolving their stored FCM device token. */
  async sendToUser(
    user_id: string,
    title: string,
    body: string,
    data?: Record<string, any>,
  ) {
    try {
      const findUserToken = await this.userService.getUserFcmToken(user_id);

      // console.log('findUserToken: ', findUserToken);

      if (!findUserToken) {
        console.log('User fcmToken do not found!', user_id);
        throw new NotFoundException('User fcmToken do not found!');
      }

      const message: admin.messaging.Message = {
        token: findUserToken,
        notification: { title, body },
        data: data ?? {},
        apns: {
          payload: { aps: { sound: 'default' } },
        },
        android: {
          priority: 'high',
          notification: {
            sound: 'default',
            channelId: 'high_importance_channel',
          },
        },
      };

      const result = await admin.messaging().send(message);

      // console.log('result: ', result);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Multicast push to every registered FCM token in the database. */
  async sendToAllUser(title: string, body: string, data?: Record<string, any>) {
    try {
      const findUserTokens = await this.userService.findAllFcmToken();

      // console.log('findUserTokens: ', findUserTokens);

      if (!findUserTokens || !findUserTokens.data) {
        console.log('No User has fcmToken!');
        throw new NotFoundException('No User has fcmToken!');
      }

      // For sending to multiple users
      await admin.messaging().sendEachForMulticast({
        tokens: findUserTokens.data,
        notification: { title, body },
        data: data ?? {},
        apns: {
          payload: { aps: { sound: 'default' } },
        },
        android: {
          priority: 'high',
          notification: {
            sound: 'default',
            channelId: 'high_importance_channel',
          },
        },
      });
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
