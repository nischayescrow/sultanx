import { Language } from '@/types/common.type';
import { TemplateStatus } from '../schemas/notification-template.schema';

export type TemplateVersionBrief = {
  id: string;
  version: number;
  status: TemplateStatus;
  title: string;
  createdAt?: Date;
};

export type NotificationTemplateDoc = {
  id: string;
  ntId: string;
  ntName: string;
  category: string;
  channel: string;
  priority: string;
  variables: string[];
  variant: string;
  locale: Language;
  version: number;
  title: string;
  body: string;
  cta: string;
  deepLink: string | null;
  imageUrl: string | null;
  tone: string | null;
  status: TemplateStatus;
  createdBy: string;
  createdByName: string;
  createdAt?: Date;
  updatedAt?: Date;
  versions?: TemplateVersionBrief[];
};
