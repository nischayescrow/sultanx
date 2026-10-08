import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type BatchResponse } from 'firebase-admin/messaging';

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
      if (getApps().length === 0) {
        initializeApp({
          credential: cert({
            projectId,
            clientEmail,
            privateKey,
          }),
        });
      }
      this.ready = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Firebase init failed';
      this.logger.error(message);
    }
  }

  isReady(): boolean {
    return this.ready;
  }

  async sendMulticast(
    fids: string[],
    title: string,
    body: string,
    data: Record<string, string>,
    collapseKey: string,
    imageUrl?: string | null,
  ): Promise<BatchResponse> {
    const image = imageUrl?.trim() || undefined;
    return getMessaging().sendEachForMulticast({
      fids,
      notification: { title, body, imageUrl: image },
      data,
      apns: {
        headers: { 'apns-collapse-id': collapseKey },
        payload: {
          aps: {
            sound: 'default',
            mutableContent: image ? true : undefined,
          },
        },
        fcmOptions: image ? { imageUrl: image } : undefined,
      },
      android: {
        priority: 'high',
        collapseKey,
        notification: {
          sound: 'default',
          channelId: 'high_importance_channel',
          imageUrl: image,
        },
      },
    });
  }
}
