import { ServiceUnavailableException } from '@nestjs/common';

/**
 * BF34b NEW-14 (Maulik §101.1): push images upload to a storage bucket
 * behind this interface. The bucket and its credentials come from Nischay
 * (env vars only: never committed, never logged). Until a bucket store is
 * plugged in, uploads answer 503 IMAGE_STORE_NOT_CONFIGURED and templates
 * keep `image_url` pointing at images that are already hosted.
 */
export const NOTIF_IMAGE_STORE = Symbol('NOTIF_IMAGE_STORE');

export interface StoredImage {
  /** Public https URL for the template's `image_url`. */
  url: string;
}

export interface NotifImageStore {
  readonly configured: boolean;
  put(input: {
    key: string;
    contentType: string;
    bytes: Buffer;
  }): Promise<StoredImage>;
}

export class UnconfiguredImageStore implements NotifImageStore {
  readonly configured = false;
  put(): Promise<StoredImage> {
    return Promise.reject(
      new ServiceUnavailableException({ code: 'IMAGE_STORE_NOT_CONFIGURED' }),
    );
  }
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
