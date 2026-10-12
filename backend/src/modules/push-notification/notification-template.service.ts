import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  v2 as cloudinary,
  UploadApiErrorResponse,
  UploadApiResponse,
} from 'cloudinary';
import { UserService } from '@/modules/user/user.service';
import { UserBrief } from '@/modules/user/types/user.type';
import { Language, MongoEntity } from '@/types/common.type';
import {
  CreateNotificationTemplateDto,
  CreateTemplateVersionDto,
  SubmitTemplateDto,
  TemplateContentDto,
} from './dto/notification-template.dto';
import {
  findCatalogItem,
  NOTIFICATION_CATALOG,
  NotificationCatalogItem,
  unknownTemplateVariables,
} from './notification-catalog';
import { NotificationAuditRepository } from './repositories/notification-audit.repository';
import { NotificationTemplateRepository } from './repositories/notification-template.repository';
import {
  NotificationTemplate,
  TemplateStatus,
} from './schemas/notification-template.schema';
import { NotificationTemplateDoc } from './types/notification-template.type';

type CleanContent = {
  locale: Language;
  title: string;
  body: string;
  cta: string;
  deepLink: string | null;
  imageUrl: string | null;
  tone: string | null;
};

@Injectable()
export class NotificationTemplateService {
  constructor(
    private readonly templateRepo: NotificationTemplateRepository,
    private readonly auditRepo: NotificationAuditRepository,
    private readonly userService: UserService,
  ) {}

  catalog() {
    return { data: NOTIFICATION_CATALOG };
  }

  async listReady() {
    const latest = await this.templateRepo.listAllLatest();
    const groups = new Map<string, MongoEntity<NotificationTemplate>[]>();

    for (const row of latest) {
      const key = `${row.ntId}:${row.variant}`;
      const bucket = groups.get(key) ?? [];
      bucket.push(row);
      groups.set(key, bucket);
    }

    const data: {
      ntId: string;
      ntName: string;
      category: string;
      channel: string;
      priority: string;
      variant: string;
      english: ReturnType<NotificationTemplateService['readyLocale']>;
      arabic: ReturnType<NotificationTemplateService['readyLocale']>;
    }[] = [];
    for (const rows of groups.values()) {
      const english = rows.find((row) => row.locale === Language.ENGLISH);
      const arabic = rows.find((row) => row.locale === Language.ARABIC);
      if (!english || !arabic) continue;
      if (!this.isReady(english.status) || !this.isReady(arabic.status))
        continue;

      const catalog = findCatalogItem(english.ntId);
      data.push({
        ntId: english.ntId,
        ntName: catalog?.name ?? english.ntId,
        category: catalog?.category ?? '',
        channel: catalog?.channel ?? '',
        priority: catalog?.priority ?? '',
        variant: english.variant,
        english: this.readyLocale(english),
        arabic: this.readyLocale(arabic),
      });
    }

    return { data };
  }

  async resolveReadyPair(ntId: string, variant: string) {
    const catalog = this.requireCatalog(ntId);
    const letter = variant.toUpperCase();
    const english = await this.templateRepo.findLatest(
      catalog.id,
      letter,
      Language.ENGLISH,
    );
    const arabic = await this.templateRepo.findLatest(
      catalog.id,
      letter,
      Language.ARABIC,
    );

    if (!english) {
      throw new BadRequestException(
        'Add an English version and submit both languages for review',
      );
    }
    if (!arabic) {
      throw new BadRequestException(
        'Add an Arabic version and submit both languages for review',
      );
    }
    if (!this.isReady(english.status) || !this.isReady(arabic.status)) {
      throw new BadRequestException(
        'Submit the English and Arabic versions of this template for review before using them in a campaign',
      );
    }

    return { english, arabic };
  }

  async search(
    text: string | undefined,
    status: string | undefined,
    limit = 10,
    page = 0,
  ) {
    const safe = this.page(limit, page);
    const result = await this.templateRepo.searchLatest(
      this.listFilter(text, status),
      safe.limit,
      safe.page,
    );
    const names = await this.adminNames(
      result.data.map((row) => String(row.createdBy)),
    );

    return {
      data: result.data.map((row) => this.toDoc(row, names)),
      total: result.total,
      page: safe.page,
      limit: safe.limit,
    };
  }

  async find(id: string) {
    const template = await this.require(id);
    const versions = await this.templateRepo.listVersions(
      template.ntId,
      template.variant,
      template.locale,
    );
    const names = await this.adminNames([String(template.createdBy)]);
    const doc = this.toDoc(template, names);
    doc.versions = versions.map((version) => ({
      id: String(version._id),
      version: version.version,
      status: version.status,
      title: version.title,
      createdAt: version.createdAt,
    }));

    return { data: doc };
  }

  async create(dto: CreateNotificationTemplateDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const catalog = this.requireCatalog(dto.ntId);
    const variant = (dto.variant ?? 'A').toUpperCase();
    const locales = this.cleanLocales(dto.locales, catalog);

    for (const content of locales) {
      const existing = await this.templateRepo.findLatest(
        catalog.id,
        variant,
        content.locale,
      );
      if (existing) {
        throw new BadRequestException(
          `A ${this.localeName(content.locale)} version already exists. Create a new version instead.`,
        );
      }
    }

    const created: MongoEntity<NotificationTemplate>[] = [];
    for (const content of locales) {
      const row = await this.templateRepo.create({
        ntId: catalog.id,
        variant,
        version: 1,
        createdBy: actor,
        ...content,
      });
      await this.auditRepo.create({
        actor,
        action: 'template.create',
        objectType: 'template',
        objectId: String(row._id),
        before: null,
        after: this.snapshot(row),
      });
      created.push(row);
    }

    const names = await this.adminNames([actor]);
    return {
      message: 'Template created',
      data: created.map((row) => this.toDoc(row, names)),
    };
  }

  async createVersion(dto: CreateTemplateVersionDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const catalog = this.requireCatalog(dto.ntId);
    const variant = dto.variant.toUpperCase();
    const content = this.cleanLocales([dto], catalog)[0];
    const latest = await this.templateRepo.findLatest(
      catalog.id,
      variant,
      content.locale,
    );

    if (!latest) {
      throw new BadRequestException(
        'Create the template before adding a new version',
      );
    }

    const row = await this.templateRepo.create({
      ntId: catalog.id,
      variant,
      version: latest.version + 1,
      createdBy: actor,
      ...content,
    });

    await this.auditRepo.create({
      actor,
      action: 'template.version',
      objectType: 'template',
      objectId: String(row._id),
      before: this.snapshot(latest),
      after: this.snapshot(row),
    });

    const names = await this.adminNames([actor]);
    return {
      message: 'New version saved',
      data: this.toDoc(row, names),
    };
  }

  async submit(dto: SubmitTemplateDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const catalog = this.requireCatalog(dto.ntId);
    const variant = dto.variant.toUpperCase();
    const english = await this.templateRepo.findLatest(
      catalog.id,
      variant,
      Language.ENGLISH,
    );
    const arabic = await this.templateRepo.findLatest(
      catalog.id,
      variant,
      Language.ARABIC,
    );

    if (!english) {
      throw new BadRequestException(
        'Add an English version before submitting for review',
      );
    }
    if (!arabic) {
      throw new BadRequestException(
        'Add an Arabic version before submitting for review',
      );
    }

    this.assertDraftPair(english);
    this.assertDraftPair(arabic);

    const updated: MongoEntity<NotificationTemplate>[] = [];
    for (const current of [english, arabic]) {
      const next = await this.templateRepo.setStatus(
        String(current._id),
        TemplateStatus.REVIEW,
      );
      if (!next) throw new NotFoundException('Template not found');
      updated.push(next);
    }

    await this.auditRepo.create({
      actor,
      action: 'template.submit',
      objectType: 'template',
      objectId: `${catalog.id}:${variant}`,
      before: {
        english: this.snapshot(english),
        arabic: this.snapshot(arabic),
      },
      after: {
        english: this.snapshot(updated[0]),
        arabic: this.snapshot(updated[1]),
      },
    });

    const names = await this.adminNames(
      updated.map((row) => String(row.createdBy)),
    );
    return {
      message: 'Submitted for review',
      data: updated.map((row) => this.toDoc(row, names)),
    };
  }

  async archive(id: string, adminId?: string) {
    const actor = this.adminId(adminId);
    const current = await this.require(id);

    if (current.status === TemplateStatus.ARCHIVED) {
      throw new BadRequestException('This version is already archived');
    }

    const next = await this.templateRepo.setStatus(id, TemplateStatus.ARCHIVED);
    if (!next) throw new NotFoundException('Template not found');

    await this.auditRepo.create({
      actor,
      action: 'template.archive',
      objectType: 'template',
      objectId: id,
      before: this.snapshot(current),
      after: this.snapshot(next),
    });

    const names = await this.adminNames([String(next.createdBy)]);
    return {
      message: 'Version archived',
      data: this.toDoc(next, names),
    };
  }

  private isReady(status: TemplateStatus) {
    return (
      status === TemplateStatus.REVIEW || status === TemplateStatus.APPROVED
    );
  }

  private readyLocale(template: MongoEntity<NotificationTemplate>) {
    return {
      id: String(template._id),
      version: template.version,
      status: template.status,
      title: template.title,
      body: template.body,
      cta: template.cta,
      deepLink: template.deepLink ?? null,
      imageUrl: template.imageUrl ?? null,
      tone: template.tone ?? null,
    };
  }

  private assertDraftPair(template: MongoEntity<NotificationTemplate>) {
    if (template.status === TemplateStatus.DRAFT) return;

    throw new BadRequestException(
      `The ${this.localeName(template.locale)} version is ${this.statusName(template.status)}. Create a new draft version of both languages before submitting.`,
    );
  }

  private cleanLocales(
    locales: TemplateContentDto[],
    catalog: NotificationCatalogItem,
  ): CleanContent[] {
    const seen = new Set<Language>();
    return locales.map((locale) => {
      if (seen.has(locale.locale)) {
        throw new BadRequestException('Each language can be saved once');
      }
      seen.add(locale.locale);

      const title = locale.title.trim();
      const body = locale.body.trim();
      const cta = locale.cta.trim();
      if (!title || !body || !cta) {
        throw new BadRequestException('Title, body, and button are required');
      }

      const unknown = unknownTemplateVariables(
        `${title}\n${body}\n${cta}`,
        catalog.variables,
      );
      if (unknown.length) {
        throw new BadRequestException(
          `Unknown variable {${unknown[0]}} for ${catalog.id}`,
        );
      }

      const deepLink = locale.deepLink?.trim() || catalog.deepLink || null;
      const imageUrl = locale.imageUrl?.trim() || null;
      const tone = locale.tone?.trim() || null;

      return {
        locale: locale.locale,
        title,
        body,
        cta,
        deepLink,
        imageUrl,
        tone,
      };
    });
  }

  private listFilter(text: string | undefined, status: string | undefined) {
    const filter: Record<string, unknown> = {};
    const parsed = this.parseStatus(status);
    if (parsed !== undefined) filter.status = parsed;

    const trimmed = text?.trim();
    if (!trimmed) return filter;

    const safe = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const needle = trimmed.toLowerCase();
    const ntIds = NOTIFICATION_CATALOG.filter(
      (item) =>
        item.id.toLowerCase().includes(needle) ||
        item.name.toLowerCase().includes(needle),
    ).map((item) => item.id);

    filter.$or = [
      { title: { $regex: safe, $options: 'i' } },
      { ntId: { $regex: safe, $options: 'i' } },
      { variant: { $regex: `^${safe}$`, $options: 'i' } },
      ...(ntIds.length ? [{ ntId: { $in: ntIds } }] : []),
    ];

    return filter;
  }

  private parseStatus(status: string | undefined): TemplateStatus | undefined {
    if (status === undefined || status === '') return undefined;
    const parsed = Number(status);
    const allowed = [
      TemplateStatus.DRAFT,
      TemplateStatus.REVIEW,
      TemplateStatus.APPROVED,
      TemplateStatus.ARCHIVED,
    ];
    if (!allowed.includes(parsed)) {
      throw new BadRequestException('Invalid template status');
    }
    return parsed;
  }

  private requireCatalog(ntId: string): NotificationCatalogItem {
    const item = findCatalogItem(ntId);
    if (!item) throw new NotFoundException('Unknown notification type');
    return item;
  }

  private async require(
    id: string,
  ): Promise<MongoEntity<NotificationTemplate>> {
    const template = await this.templateRepo.findById(id);
    if (!template) throw new NotFoundException('Template not found');
    return template;
  }

  private toDoc(
    template: MongoEntity<NotificationTemplate>,
    names: Map<string, string>,
  ): NotificationTemplateDoc {
    const catalog = findCatalogItem(template.ntId);
    return {
      id: String(template._id),
      ntId: template.ntId,
      ntName: catalog?.name ?? template.ntId,
      category: catalog?.category ?? '',
      channel: catalog?.channel ?? '',
      priority: catalog?.priority ?? '',
      variables: catalog?.variables ?? [],
      variant: template.variant,
      locale: template.locale,
      version: template.version,
      title: template.title,
      body: template.body,
      cta: template.cta,
      deepLink: template.deepLink ?? null,
      imageUrl: template.imageUrl ?? null,
      tone: template.tone ?? null,
      status: template.status,
      createdBy: String(template.createdBy),
      createdByName: names.get(String(template.createdBy)) ?? '',
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
    };
  }

  async uploadImage(buffer: Buffer, mime: string) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      throw new BadRequestException('Image must be a PNG, JPEG, or WebP file');
    }
    const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const key = process.env.CLOUDINARY_API_KEY?.trim();
    const secret = process.env.CLOUDINARY_API_SECRET?.trim();
    if (!cloud || !key || !secret) {
      throw new BadRequestException(
        'Add Cloudinary credentials to the server environment',
      );
    }

    cloudinary.config({
      cloud_name: cloud,
      api_key: key,
      api_secret: secret,
      secure: true,
    });

    try {
      const uploaded = await new Promise<UploadApiResponse>(
        (resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: 'sultanx/notifications', resource_type: 'image' },
            (
              error: UploadApiErrorResponse | undefined,
              result: UploadApiResponse | undefined,
            ) => {
              if (error || !result?.secure_url) {
                reject(error ?? new Error('Image upload failed'));
                return;
              }
              resolve(result);
            },
          );
          stream.end(buffer);
        },
      );
      return { data: { imageUrl: uploaded.secure_url } };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : (error as UploadApiErrorResponse | undefined)?.message;
      throw new BadRequestException(message || 'Image upload failed');
    }
  }

  private snapshot(
    template: MongoEntity<NotificationTemplate>,
  ): Record<string, unknown> {
    return {
      id: String(template._id),
      ntId: template.ntId,
      variant: template.variant,
      locale: template.locale,
      version: template.version,
      title: template.title,
      body: template.body,
      cta: template.cta,
      deepLink: template.deepLink ?? null,
      imageUrl: template.imageUrl ?? null,
      tone: template.tone ?? null,
      status: template.status,
    };
  }

  private async adminNames(ids: string[]): Promise<Map<string, string>> {
    const briefs = await this.userService.findBriefByIds([...new Set(ids)]);
    return new Map(briefs.map((brief) => [brief.id, this.personName(brief)]));
  }

  private personName(user: UserBrief): string {
    const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
    return name || user.playerId;
  }

  private localeName(locale: Language) {
    return locale === Language.ARABIC ? 'Arabic' : 'English';
  }

  private statusName(status: TemplateStatus) {
    if (status === TemplateStatus.REVIEW) return 'in review';
    if (status === TemplateStatus.APPROVED) return 'approved';
    if (status === TemplateStatus.ARCHIVED) return 'archived';
    return 'a draft';
  }

  private adminId(adminId?: string): string {
    if (!adminId) throw new UnauthorizedException();
    return adminId;
  }

  private page(limit: number, page: number) {
    const safeLimit = Number(limit) > 0 ? Math.min(Number(limit), 100) : 10;
    const safePage = Number(page) >= 0 ? Number(page) : 0;
    return { limit: safeLimit, page: safePage };
  }
}
