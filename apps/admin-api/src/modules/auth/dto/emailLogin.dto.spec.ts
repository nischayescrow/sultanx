import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { EmailLoginDto } from './emailLogin.dto';

/** Matches global ValidationPipe options in main.ts */
const validationPipe = new ValidationPipe({
  stopAtFirstError: true,
  forbidNonWhitelisted: true,
  transform: true,
  whitelist: true,
});

async function transformDto<T>(
  metatype: new (...args: unknown[]) => T,
  payload: unknown,
): Promise<T> {
  return validationPipe.transform(payload, {
    type: 'body',
    metatype,
  }) as Promise<T>;
}

const validLoginPayload = {
  username: 'admin@example.com',
  password: 'SecurePass123!',
};

describe('EmailLoginDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(EmailLoginDto, validLoginPayload);

    expect(result).toEqual({
      username: 'admin@example.com',
      password: 'SecurePass123!',
    });
  });

  describe('required fields', () => {
    it.each(['username', 'password'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validLoginPayload };
        delete payload[field];

        await expect(
          transformDto(EmailLoginDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when username is empty string', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          username: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when password is empty string', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          password: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types / formats', () => {
    it('accepts a username that is not an email (ADM-01, 2026-10-22)', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          username: 'bilkesh.ops',
        }),
      ).resolves.toMatchObject({ username: 'bilkesh.ops' });
    });

    it('rejects non-string username', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          username: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string password', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          password: 12345,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
