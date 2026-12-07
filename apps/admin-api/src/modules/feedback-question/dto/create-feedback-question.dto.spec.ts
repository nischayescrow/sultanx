import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  CreateFeedbackQuestionDto,
  UpdateFeedbackQuestionDto,
} from './create-feedback-question.dto';
import { FeedabackQuestionTypes } from '../schemas/feedbackQue.schema';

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
  question: 'How was the race?',
  questionType: FeedabackQuestionTypes.RADIO,
  options: {
    0: 'Great',
    1: 'Okay',
    2: 'Poor',
  },
  isActive: true,
};

describe('CreateFeedbackQuestionDto', () => {
  it('accepts a valid full payload', async () => {
    const result = await transformDto(
      CreateFeedbackQuestionDto,
      validCreatePayload,
    );

    expect(result).toEqual(
      expect.objectContaining({
        question: 'How was the race?',
        questionType: FeedabackQuestionTypes.RADIO,
        isActive: true,
      }),
    );
    expect(result.options).toEqual(
      expect.objectContaining({
        0: 'Great',
        1: 'Okay',
        2: 'Poor',
      }),
    );
  });

  it('accepts a valid payload with only required fields', async () => {
    const result = await transformDto(CreateFeedbackQuestionDto, {
      question: 'Any comments?',
      questionType: FeedabackQuestionTypes.STRING,
    });

    expect(result).toEqual({
      question: 'Any comments?',
      questionType: FeedabackQuestionTypes.STRING,
    });
  });

  it('coerces string questionType to number via @Type', async () => {
    const result = await transformDto(CreateFeedbackQuestionDto, {
      question: 'Pick one',
      questionType: '1',
    });

    expect(result.questionType).toBe(FeedabackQuestionTypes.CHECKBOX);
  });

  describe('required fields', () => {
    it.each(['question', 'questionType'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateFeedbackQuestionDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when question is empty string', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          ...validCreatePayload,
          question: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string question', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          ...validCreatePayload,
          question: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-boolean isActive', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          ...validCreatePayload,
          isActive: 'yes',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-object options', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          ...validCreatePayload,
          options: 'not-object',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects array options', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          ...validCreatePayload,
          options: ['a', 'b'],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid FeedabackQuestionTypes values', async () => {
      const stringType = await transformDto(CreateFeedbackQuestionDto, {
        question: 'Q1',
        questionType: FeedabackQuestionTypes.STRING,
      });
      const checkbox = await transformDto(CreateFeedbackQuestionDto, {
        question: 'Q2',
        questionType: FeedabackQuestionTypes.CHECKBOX,
      });

      expect(stringType.questionType).toBe(FeedabackQuestionTypes.STRING);
      expect(checkbox.questionType).toBe(FeedabackQuestionTypes.CHECKBOX);
    });

    it('rejects invalid questionType enum value', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          question: 'Q',
          questionType: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateFeedbackQuestionDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateFeedbackQuestionDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateFeedbackQuestionDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateFeedbackQuestionDto, {
      isActive: false,
    });

    expect(result).toEqual({ isActive: false });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateFeedbackQuestionDto, {
      question: 'Updated question',
      questionType: FeedabackQuestionTypes.CHECKBOX,
    });

    expect(result).toEqual({
      question: 'Updated question',
      questionType: FeedabackQuestionTypes.CHECKBOX,
    });
  });

  it('still validates provided fields (empty question)', async () => {
    await expect(
      transformDto(UpdateFeedbackQuestionDto, { question: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates provided fields (invalid enum)', async () => {
    await expect(
      transformDto(UpdateFeedbackQuestionDto, { questionType: 99 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateFeedbackQuestionDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
