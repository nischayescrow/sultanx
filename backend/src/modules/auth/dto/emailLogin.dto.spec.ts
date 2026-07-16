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
  email: 'admin@example.com',
  password: 'SecurePass123!',
};

describe('EmailLoginDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(EmailLoginDto, validLoginPayload);

    expect(result).toEqual({
      email: 'admin@example.com',
      password: 'SecurePass123!',
    });
  });

  describe('required fields', () => {
    it.each(['email', 'password'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validLoginPayload };
        delete payload[field];

        await expect(
          transformDto(EmailLoginDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when email is empty string', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          email: '',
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
    it('rejects invalid email format', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          email: 'not-an-email',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string email', async () => {
      await expect(
        transformDto(EmailLoginDto, {
          ...validLoginPayload,
          email: 123,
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
