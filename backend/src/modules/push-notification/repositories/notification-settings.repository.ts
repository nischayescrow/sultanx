import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { defaultCategoryFlags } from '../notification-guardrails';
import {
  NotificationSettings,
  NotificationSettingsDocument,
} from '../schemas/notification-settings.schema';

export const GUARDRAIL_KEY = 'guardrails';

export type SettingsRecord = NotificationSettings & { _id: Types.ObjectId };

const insertedDefaults = () => ({
  key: GUARDRAIL_KEY,
  enabled: true,
  categories: defaultCategoryFlags(),
  dailyCap: 2,
  weeklyCap: 6,
  quietStart: '23:00',
  quietEnd: '09:00',
  ramadanStart: null,
  ramadanEnd: null,
  ramadanWindowStart: '19:30',
  ramadanWindowEnd: '23:30',
  fallbackTimezone: 'Asia/Riyadh',
  dropNight: null,
  seasonEnd: null,
  updatedBy: null,
});

@Injectable()
export class NotificationSettingsRepository {
  constructor(
    @InjectModel(NotificationSettings.name)
    private readonly settingsModel: Model<NotificationSettingsDocument>,
  ) {}

  async get(): Promise<SettingsRecord> {
    const doc = await this.settingsModel
      .findOneAndUpdate(
        { key: GUARDRAIL_KEY },
        { $setOnInsert: insertedDefaults() },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<SettingsRecord>();
    return doc!;
  }

  async update(
    data: Partial<NotificationSettings>,
  ): Promise<SettingsRecord> {
    await this.get();
    const doc = await this.settingsModel
      .findOneAndUpdate(
        { key: GUARDRAIL_KEY },
        { $set: data },
        { returnDocument: 'after' },
      )
      .lean<SettingsRecord>();
    return doc!;
  }
}
