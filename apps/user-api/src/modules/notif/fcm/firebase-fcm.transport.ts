import { Logger } from '@nestjs/common';
import type { Messaging } from 'firebase-admin/messaging';
import type { FcmMessage, FcmResult, FcmTransport } from './fcm.transport';
import { NotifCategory } from '../types/notif.types';

export interface FirebaseCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** Android importance per channel: system high, liveops default (Architecture). */
const HIGH_PRIORITY: ReadonlySet<NotifCategory> = new Set([
  NotifCategory.SYSTEM,
  NotifCategory.SOCIAL,
]);

/**
 * firebase-admin `sendEach` (500 per call). The app is initialised lazily on
 * the first send under its own name, so it never clashes with another
 * firebase-admin app in the process. Credentials are never logged.
 */
export class FirebaseFcmTransport implements FcmTransport {
  readonly live = true;
  private readonly logger = new Logger(FirebaseFcmTransport.name);
  private messaging?: Promise<Messaging>;

  constructor(private readonly creds: FirebaseCredentials) {}

  async sendEach(messages: FcmMessage[]): Promise<FcmResult[]> {
    if (messages.length === 0) return [];
    const messaging = await this.client();
    const res = await messaging.sendEach(
      messages.map((m) => ({
        // The Unity Firebase SDK registers Installation IDs; `token` is deprecated.
        fid: m.token,
        notification: {
          title: m.title,
          body: m.body,
          imageUrl: m.imageUrl ?? undefined,
        },
        data: m.data,
        android: {
          collapseKey: m.collapseKey,
          priority: HIGH_PRIORITY.has(m.category) ? 'high' : 'normal',
          notification: {
            channelId: m.category,
            imageUrl: m.imageUrl ?? undefined,
          },
        },
        apns: {
          headers: { 'apns-collapse-id': m.collapseKey },
          payload: {
            aps: {
              category: m.category,
              sound: 'default',
              mutableContent: m.imageUrl ? true : undefined,
            },
          },
          fcmOptions: m.imageUrl ? { imageUrl: m.imageUrl } : undefined,
        },
      })),
    );
    return res.responses.map((r) => ({
      success: r.success,
      messageId: r.messageId,
      errorCode: r.error?.code,
    }));
  }

  private client(): Promise<Messaging> {
    this.messaging ??= (async () => {
      const { cert, getApps, initializeApp } =
        await import('firebase-admin/app');
      const { getMessaging } = await import('firebase-admin/messaging');
      const name = 'sultanx-notif';
      const app =
        getApps().find((a) => a.name === name) ??
        initializeApp(
          {
            credential: cert({
              projectId: this.creds.projectId,
              clientEmail: this.creds.clientEmail,
              privateKey: this.creds.privateKey.replace(/\\n/g, '\n'),
            }),
          },
          name,
        );
      this.logger.log('FCM transport ready');
      return getMessaging(app);
    })();
    return this.messaging;
  }
}

/**
 * Default transport while `FCM_SEND_ENABLED` is not `true` (no FCM project
 * per environment yet): accepts every message, sends nothing, logs only the
 * NT and the send id (never tokens or copy).
 */
export class StubFcmTransport implements FcmTransport {
  readonly live = false;
  private readonly logger = new Logger('FcmStub');
  private seq = 0;

  sendEach(messages: FcmMessage[]): Promise<FcmResult[]> {
    for (const m of messages) {
      this.logger.debug(`stub push nt=${m.data.nt} send=${m.data.send_id}`);
    }
    return Promise.resolve(
      messages.map(() => ({ success: true, messageId: `stub-${++this.seq}` })),
    );
  }
}
