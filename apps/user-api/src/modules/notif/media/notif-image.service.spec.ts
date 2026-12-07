import { BadRequestException, HttpException } from '@nestjs/common';
import {
  assertUploadedImage,
  imageBucketEnvSet,
  UnconfiguredImageStore,
} from './notif-image-store';
import {
  NOTIF_IMAGE_MAX_BYTES,
  NotifImageService,
} from './notif-image.service';

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
]);
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as HttpException;
    return [err.getStatus(), (err.getResponse() as { code: string }).code];
  }
};

describe('BF34b NEW-14 push image upload', () => {
  const audit = { record: jest.fn(async () => undefined) };

  it('no bucket yet: a valid image answers 503 IMAGE_STORE_NOT_CONFIGURED, nothing audited', async () => {
    const svc = new NotifImageService(
      new UnconfiguredImageStore(),
      audit as never,
    );
    expect(svc.status()).toMatchObject({
      configured: false,
      max_bytes: NOTIF_IMAGE_MAX_BYTES,
    });
    expect(
      await code(
        svc.upload(
          { content_type: 'image/png', data_base64: PNG.toString('base64') },
          null,
        ),
      ),
    ).toEqual([503, 'IMAGE_STORE_NOT_CONFIGURED']);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('checks type, size and file signature before the store', async () => {
    const put = jest.fn();
    const svc = new NotifImageService(
      { configured: true, put } as never,
      audit as never,
    );
    const b64 = (b: Buffer) => b.toString('base64');
    expect(
      await code(
        svc.upload({ content_type: 'image/gif', data_base64: b64(PNG) }, null),
      ),
    ).toEqual([400, 'IMAGE_TYPE_NOT_ALLOWED']);
    expect(
      await code(
        svc.upload({ content_type: 'image/jpeg', data_base64: b64(PNG) }, null),
      ),
    ).toEqual([400, 'IMAGE_TYPE_MISMATCH']);
    const big = Buffer.concat([PNG, Buffer.alloc(NOTIF_IMAGE_MAX_BYTES)]);
    expect(
      await code(
        svc.upload({ content_type: 'image/png', data_base64: b64(big) }, null),
      ),
    ).toEqual([413, 'IMAGE_TOO_LARGE']);
    expect(put).not.toHaveBeenCalled();
  });

  it('stored: content-addressed key, URL returned, audit row', async () => {
    const put = jest.fn(async ({ key }: { key: string }) => ({
      url: `https://img.example.test/${key}`,
    }));
    const svc = new NotifImageService(
      { configured: true, put } as never,
      audit as never,
    );
    const out = await svc.upload(
      { content_type: 'image/png', data_base64: PNG.toString('base64') },
      'staff1',
    );
    expect(out.key).toMatch(/^notif\/[0-9a-f]{24}\.png$/);
    expect(out.url).toBe(`https://img.example.test/${out.key}`);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: expect.stringMatching(/^notif_image:/),
      }),
      { actorId: 'staff1' },
    );
  });

  it('bucket env counts as set only when all three vars are present', () => {
    expect(imageBucketEnvSet({ NOTIF_IMAGE_BUCKET: 'b' })).toBe(false);
    expect(
      imageBucketEnvSet({
        NOTIF_IMAGE_BUCKET: 'b',
        NOTIF_IMAGE_PUBLIC_BASE_URL: 'https://x',
        NOTIF_IMAGE_BUCKET_CREDENTIALS: 'c',
      }),
    ).toBe(true);
  });
});

describe('§105 NEW-14 correction: no image URL fallback (ADM-23a)', () => {
  it('a template image must be a URL the store handed out; none while no store is set up', () => {
    expect(() => assertUploadedImage(null, undefined)).not.toThrow();
    expect(() =>
      assertUploadedImage(
        'https://cdn.example.com/a.png',
        new UnconfiguredImageStore(),
      ),
    ).toThrow(BadRequestException);
    const store = {
      configured: true,
      owns: (u: string) => u.startsWith('https://img.example/'),
      put: jest.fn(),
    };
    expect(() =>
      assertUploadedImage('https://img.example/push/1.png', store),
    ).not.toThrow();
    expect(() =>
      assertUploadedImage('https://elsewhere.example/1.png', store),
    ).toThrow(BadRequestException);
  });
});
