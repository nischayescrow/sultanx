import { Module, OnModuleInit } from '@nestjs/common';
import { FirebaseService } from './firebase.service';
import { FirebaseController } from './firebase.controller';
import * as admin from 'firebase-admin';

@Module({
  controllers: [FirebaseController],
  providers: [FirebaseService],
})
export class FirebaseModule implements OnModuleInit {
  /** Initializes Firebase Admin once from env credentials (idempotent if already init). */
  onModuleInit() {
    try {
      admin.app();
    } catch {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: process.env.FIREBASE_PROJECT_ID!,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
          privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
        }),
      });
    }
  }
}
