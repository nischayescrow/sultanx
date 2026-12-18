import * as z from 'zod';
import { NOTIF_CATEGORIES } from '../types/notif.types';
import {
  CampaignChannel,
  CampaignRepeat,
  CampaignStatus,
} from '../schemas/notif-campaign.schema';
import { TemplateLocale } from '../schemas/notif-template.schema';

const ntId = z.string().regex(/^NT-\d{3}$/);
const variant = z.string().regex(/^[A-G]$/);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const reason = z.string().trim().min(1).max(500);
const password = z.string().min(1).max(200);
const deeplink = z
  .string()
  .regex(/^(sultanx:\/\/)?[a-z0-9_]+(\/[A-Za-z0-9_.{}-]+)*$/)
  .max(200);
const varValues = z
  .record(z.string().regex(/^[a-z_][a-z0-9_]{0,31}$/), z.string().max(120))
  .refine((v) => Object.keys(v).length <= 20, 'too many variables');

export const templateBody = z.strictObject({
  nt: ntId,
  variant,
  locale: z.enum(TemplateLocale),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(500),
  cta: z.string().trim().min(1).max(40),
  image_url: z.url().max(1000).nullable().optional(),
  tone: z.string().trim().max(80).nullable().optional(),
});
export type TemplateBody = z.infer<typeof templateBody>;

export const scheduleBody = z
  .strictObject({
    mode: z.enum(['once', 'recurring']),
    local_time: z.boolean(),
    at: z.iso.datetime().nullable().default(null),
    day: day.nullable().default(null),
    slot: clock.nullable().default(null),
    repeat: z.enum(CampaignRepeat).nullable().default(null),
    weekday: z.number().int().min(1).max(7).nullable().default(null),
    until: day.nullable().default(null),
  })
  .superRefine((s, ctx) => {
    const need = (ok: boolean, path: string, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: [path], message });
    };
    if (s.mode === 'once' && !s.local_time) {
      need(!!s.at, 'at', 'a one-shot server-clock send needs `at`');
    }
    if (s.mode === 'once' && s.local_time) {
      need(
        !!s.day && !!s.slot,
        'day',
        'a local-time send needs `day` and `slot`',
      );
    }
    if (s.mode === 'recurring') {
      need(
        !!s.slot && !!s.repeat,
        'repeat',
        'recurring needs `repeat` and `slot`',
      );
      need(
        s.repeat !== CampaignRepeat.WEEKLY || !!s.weekday,
        'weekday',
        'weekly needs `weekday`',
      );
    }
  });

export const campaignBody = z
  .strictObject({
    name: z.string().trim().min(1).max(120),
    nt: ntId,
    channel: z.enum(CampaignChannel).default(CampaignChannel.PUSH),
    /** A and optionally B (A/B split). */
    variants: z.array(variant).min(1).max(2),
    split_percent: z.number().int().min(1).max(99).nullable().default(null),
    /**
     * BF14: an LY-05 test (EX-034 NT-010 / EX-035 NT-023) whose assignment
     * picks the copy arm; replaces `split_percent`.
     */
    exp_id: z
      .string()
      .regex(/^EX-\d{3}$/, 'exp_id is EX-###')
      .nullable()
      .default(null),
    holdout_percent: z.number().int().min(0).max(50).default(5),
    vars: varValues.default({}),
    notice: z
      .strictObject({
        en: z.string().trim().min(1).max(2000),
        ar: z.string().trim().max(2000).nullable().optional(),
      })
      .nullable()
      .default(null),
    deeplink: deeplink.nullable().default(null),
    segment_id: z.string().regex(/^SG-\d{2}$/),
    schedule: scheduleBody,
  })
  .superRefine((c, ctx) => {
    if (c.exp_id !== null) {
      if (c.split_percent !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['split_percent'],
          message: 'a test campaign takes its split from the experiment',
        });
      }
      if (c.variants.length !== 2) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants'],
          message: "a test campaign needs the experiment's two variants",
        });
      }
      if (c.channel !== CampaignChannel.PUSH) {
        ctx.addIssue({
          code: 'custom',
          path: ['exp_id'],
          message: 'only push campaigns can run a test',
        });
      }
    } else if ((c.variants.length === 2) !== (c.split_percent !== null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['split_percent'],
        message: 'an A/B split needs two variants and split_percent',
      });
    }
    if (c.channel === CampaignChannel.INBOX && !c.notice) {
      ctx.addIssue({
        code: 'custom',
        path: ['notice'],
        message: 'an Inbox notice needs `notice.en`',
      });
    }
  });
export type CampaignBody = z.infer<typeof campaignBody>;

export const campaignListQuery = z.strictObject({
  status: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(CampaignStatus)))
    .optional(),
  nt: ntId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const approveBody = z.strictObject({
  password,
  comment: z.string().trim().max(500).nullable().optional(),
});

export const commentBody = z.strictObject({
  comment: z.string().trim().min(1).max(500),
});

export const reasonBody = z.strictObject({ reason });

export const rescheduleBody = z.strictObject({ schedule: scheduleBody });

export const killSwitchBody = z.strictObject({
  /** `global` or one of the 6 categories. */
  scope: z.enum(['global', ...NOTIF_CATEGORIES]),
  enabled: z.boolean(),
  reason,
  password,
});

export const testDeviceBody = z.strictObject({
  /** The test account's public 10-digit Player ID. */
  player_id: z.string().regex(/^\d{6,12}$/),
  label: z.string().trim().min(1).max(64),
});

export const testSendBody = z
  .strictObject({
    template_id: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    nt: ntId.optional(),
    variant: variant.optional(),
    variables: varValues.default({}),
    device_ids: z
      .array(z.string().regex(/^[a-f0-9]{24}$/))
      .min(1)
      .max(20),
  })
  .refine((b) => !!b.template_id || !!b.nt, 'send template_id or nt');

export const lintBody = z.strictObject({
  nt: ntId,
  title_en: z.string().max(500),
  body_en: z.string().max(2000),
  cta_en: z.string().max(100).nullable().optional(),
  title_ar: z.string().max(500).nullable().optional(),
  body_ar: z.string().max(2000).nullable().optional(),
  cta_ar: z.string().max(100).nullable().optional(),
  vars: varValues.optional(),
});

/** TC-887 · ADM-24 drag preview: the day a campaign would move to. */
export const clashQuery = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD'),
});

export const monthQuery = z.strictObject({
  month: z.string().regex(/^\d{4}-\d{2}$/),
});
