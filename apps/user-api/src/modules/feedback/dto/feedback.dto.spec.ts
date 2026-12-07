import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateFeedbackDto, UpdateFeedbackDto } from './create-feedback.dto';

describe('Feedback DTOs (unit)', () => {
  it('CreateFeedbackDto accepts valid rating', async () => {
    const errors = await validateDto(CreateFeedbackDto, {
      rating: 4,
      description: 'great',
      questions: { q1: 'yes' },
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateFeedbackDto rejects rating above 5', async () => {
    const errors = await validateDto(CreateFeedbackDto, { rating: 6 });
    expect(hasErrorOn(errors, 'rating')).toBe(true);
  });

  it('CreateFeedbackDto rejects missing rating', async () => {
    const errors = await validateDto(CreateFeedbackDto, {});
    expect(hasErrorOn(errors, 'rating')).toBe(true);
  });

  it('UpdateFeedbackDto accepts partial', async () => {
    const errors = await validateDto(UpdateFeedbackDto, { description: 'x' });
    expect(errors).toHaveLength(0);
  });
});
