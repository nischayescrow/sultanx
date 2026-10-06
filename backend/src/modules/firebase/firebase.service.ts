import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as admin from 'firebase-admin';

@Injectable()
export class FirebaseService implements OnModuleInit {
  private readonly logger = new Logger(FirebaseService.name);
  private ready = false;

  /**
   * Same credential env vars as the user backend Firebase module.
   * A missing key keeps the rest of admin running; sends fail with a clear error.
   */
  onModuleInit() {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!projectId || !clientEmail || !privateKey) {
      this.logger.error(
        'Firebase credentials are missing. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY.',
      );
      return;
    }

    try {
      admin.app();
      this.ready = true;
    } catch {
      try {
        admin.initializeApp({
          credential: admin.credential.cert({
            projectId,
            clientEmail,
            privateKey,
          }),
        });
        this.ready = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Firebase init failed';
        this.logger.error(message);
      }
    }
  }

  isReady(): boolean {
    return this.ready;
  }

  async sendMulticast(
    tokens: string[],
    title: string,
    body: string,
    data: Record<string, string>,
    collapseKey: string,
  ): Promise<admin.messaging.BatchResponse> {
    return admin.messaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
      data,
      apns: {
        headers: { 'apns-collapse-id': collapseKey },
        payload: { aps: { sound: 'default' } },
      },
      android: {
        priority: 'high',
        collapseKey,
        notification: {
          sound: 'default',
          channelId: 'high_importance_channel',
        },
      },
    });
  }
}
