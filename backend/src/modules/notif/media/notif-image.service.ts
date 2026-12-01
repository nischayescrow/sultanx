import {
  BadRequestException,
  Inject,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import {
  NOTIF_IMAGE_STORE,
  imageBucketEnvSet,
  type NotifImageStore,
} from './notif-image-store';

/**
 * Push image limits. 700 KB keeps the base64 JSON body under the 1 MiB HTTP
 * body limit and under FCM's 1 MB notification-image limit.
 */
export const NOTIF_IMAGE_MAX_BYTES = 700 * 1024;
/** Types FCM shows on Android and iOS, with their file signatures. */
const TYPES: Readonly<Record<string, { ext: string; magic: number[] }>> = {
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
};
export const NOTIF_IMAGE_TYPES = Object.keys(TYPES);

/** BF34b NEW-14: validates a push image and stores it in the bucket. */
@Injectable()
export class NotifImageService {
  constructor(
    @Inject(NOTIF_IMAGE_STORE) private readonly store: NotifImageStore,
    private readonly audit: AdminAuditService,
  ) {}

  status() {
    return {
      configured: this.store.configured,
      bucket_env_set: imageBucketEnvSet(),
      max_bytes: NOTIF_IMAGE_MAX_BYTES,
      types: NOTIF_IMAGE_TYPES,
    };
  }

  async upload(
    input: { content_type: string; data_base64: string },
    actorId: string | null,
  ) {
    const type = TYPES[input.content_type];
    if (!type)
      throw new BadRequestException({ code: 'IMAGE_TYPE_NOT_ALLOWED' });
    const bytes = Buffer.from(input.data_base64, 'base64');
    if (bytes.length === 0)
      throw new BadRequestException({ code: 'IMAGE_EMPTY' });
    if (bytes.length > NOTIF_IMAGE_MAX_BYTES) {
      throw new PayloadTooLargeException({ code: 'IMAGE_TOO_LARGE' });
    }
    if (!type.magic.every((b, i) => bytes[i] === b)) {
      throw new BadRequestException({ code: 'IMAGE_TYPE_MISMATCH' });
    }
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 24);
    const key = `notif/${hash}.${type.ext}`;
    const stored = await this.store.put({
      key,
      contentType: input.content_type,
      bytes,
    });
    await this.audit.record(
      {
        target: `notif_image:${hash}`,
        before: null,
        after: {
          url: stored.url,
          bytes: bytes.length,
          content_type: input.content_type,
        },
      },
      { actorId },
    );
    return { url: stored.url, key, bytes: bytes.length };
  }
}
