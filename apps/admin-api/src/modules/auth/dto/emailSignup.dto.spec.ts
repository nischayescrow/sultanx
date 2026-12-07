import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { EmailSignupDto } from './emailSignup.dto';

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

const validSignupPayload = {
  email: 'new.admin@example.com',
  password: 'SecurePass123!',
  first_name: 'E2E',
  last_name: 'Admin',
};

describe('EmailSignupDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(EmailSignupDto, validSignupPayload);

    expect(result).toEqual({
      email: 'new.admin@example.com',
      password: 'SecurePass123!',
      first_name: 'E2E',
      last_name: 'Admin',
    });
  });

  describe('required fields', () => {
    it.each(['email', 'password', 'first_name', 'last_name'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validSignupPayload };
        delete payload[field];

        await expect(
          transformDto(EmailSignupDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['email', 'password', 'first_name', 'last_name'] as const)(
      'rejects when %s is empty string',
      async (field) => {
        await expect(
          transformDto(EmailSignupDto, {
            ...validSignupPayload,
            [field]: '',
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );
  });

  describe('wrong types / formats', () => {
    it('rejects invalid email format', async () => {
      await expect(
        transformDto(EmailSignupDto, {
          ...validSignupPayload,
          email: 'bad-email',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['email', 'password', 'first_name', 'last_name'] as const)(
      'rejects non-string %s',
      async (field) => {
        await expect(
          transformDto(EmailSignupDto, {
            ...validSignupPayload,
            [field]: 123,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(EmailSignupDto, {
          ...validSignupPayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects camelCase firstName instead of first_name', async () => {
      await expect(
        transformDto(EmailSignupDto, {
          email: 'x@example.com',
          password: 'SecurePass123!',
          firstName: 'Ada',
          lastName: 'Lovelace',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
