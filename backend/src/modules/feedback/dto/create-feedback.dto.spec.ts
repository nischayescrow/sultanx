import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  CreateFeedbackDto,
  UpdateFeedbackDto,
} from './create-feedback.dto';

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

const validCreatePayload = {
  rating: 4,
  description: 'Great drift experience',
  questions: {
    '507f1f77bcf86cd799439011': 'yes',
  },
};

describe('CreateFeedbackDto', () => {
  it('accepts a valid full payload', async () => {
    const result = await transformDto(CreateFeedbackDto, validCreatePayload);

    expect(result).toEqual({
      rating: 4,
      description: 'Great drift experience',
      questions: {
        '507f1f77bcf86cd799439011': 'yes',
      },
    });
  });

  it('accepts a valid payload with only required rating', async () => {
    const result = await transformDto(CreateFeedbackDto, { rating: 5 });

    expect(result).toEqual({ rating: 5 });
    expect(result.description).toBeUndefined();
    expect(result.questions).toBeUndefined();
  });

  describe('required fields', () => {
    it('rejects when rating is missing', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          description: 'No rating',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types / constraints', () => {
    it('rejects non-numeric rating', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          ...validCreatePayload,
          rating: 'high',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects boolean rating', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          rating: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects rating below Min(0)', async () => {
      await expect(
        transformDto(CreateFeedbackDto, { rating: -1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects rating above Max(5)', async () => {
      await expect(
        transformDto(CreateFeedbackDto, { rating: 6 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts rating at boundaries 0 and 5', async () => {
      const zero = await transformDto(CreateFeedbackDto, { rating: 0 });
      const five = await transformDto(CreateFeedbackDto, { rating: 5 });

      expect(zero.rating).toBe(0);
      expect(five.rating).toBe(5);
    });

    it('rejects non-string description', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          rating: 3,
          description: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-object questions', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          rating: 3,
          questions: 'not-an-object',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects array questions', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          rating: 3,
          questions: ['a'],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateFeedbackDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateFeedbackDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateFeedbackDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateFeedbackDto, { rating: 2 });

    expect(result).toEqual({ rating: 2 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateFeedbackDto, {
      rating: 1,
      description: 'Updated',
    });

    expect(result).toEqual({
      rating: 1,
      description: 'Updated',
    });
  });

  it('still validates provided fields (wrong type)', async () => {
    await expect(
      transformDto(UpdateFeedbackDto, { rating: 'bad' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates rating Max(5)', async () => {
    await expect(
      transformDto(UpdateFeedbackDto, { rating: 10 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateFeedbackDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
