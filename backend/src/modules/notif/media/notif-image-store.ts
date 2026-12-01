import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * BF34b NEW-14 (Maulik §101.1): push images upload to a storage bucket
 * behind this interface. The bucket and its credentials come from Nischay
 * (env vars only: never committed, never logged). Until a bucket store is
 * plugged in, uploads answer 503 IMAGE_STORE_NOT_CONFIGURED and campaigns
 * go without an image: ADM-23a has only "Upload image", no URL fallback
 * (Maulik §105, NEW-14 correction).
 */
export const NOTIF_IMAGE_STORE = Symbol('NOTIF_IMAGE_STORE');

export interface StoredImage {
  /** Public https URL for the template's `image_url`. */
  url: string;
}

export interface NotifImageStore {
  readonly configured: boolean;
  /** True for a URL this store handed out from `put` (its public base). */
  owns(url: string): boolean;
  put(input: {
    key: string;
    contentType: string;
    bytes: Buffer;
  }): Promise<StoredImage>;
}

export class UnconfiguredImageStore implements NotifImageStore {
  readonly configured = false;
  owns(): boolean {
    return false;
  }
  put(): Promise<StoredImage> {
    return Promise.reject(
      new ServiceUnavailableException({ code: 'IMAGE_STORE_NOT_CONFIGURED' }),
    );
  }
}

/**
 * §105 NEW-14 correction: a template's `image_url` must come from an
 * upload to the store; any other URL (or any URL while no store is set up)
 * is refused.
 */
export function assertUploadedImage(
  url: string | null | undefined,
  store: NotifImageStore | undefined,
): void {
  if (!url) return;
  if (store?.owns(url)) return;
  throw new BadRequestException({
    code: 'IMAGE_URL_NOT_UPLOADED',
    message:
      'A push image must be uploaded (ADM-23a "Upload image"); an image URL is not accepted',
  });
}

type Env = Record<string, string | undefined>;

/**
 * True when every bucket env var is set (values are never returned or
 * logged). The bucket store itself is added with Nischay's bucket.
 */
export function imageBucketEnvSet(env: Env = process.env): boolean {
  return [
    'NOTIF_IMAGE_BUCKET',
    'NOTIF_IMAGE_PUBLIC_BASE_URL',
    'NOTIF_IMAGE_BUCKET_CREDENTIALS',
  ].every((k) => Boolean(env[k]?.trim()));
}
