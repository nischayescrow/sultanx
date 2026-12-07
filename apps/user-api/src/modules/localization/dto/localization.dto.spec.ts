import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateLocalizedTextDto } from './createLocalizedText.dto';

describe('Localization DTOs (unit)', () => {
  it('CreateLocalizedTextDto accepts en + optional ar', async () => {
    const errors = await validateDto(CreateLocalizedTextDto, {
      en: 'Hello',
      ar: 'مرحبا',
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateLocalizedTextDto requires en', async () => {
    const errors = await validateDto(CreateLocalizedTextDto, { ar: 'x' });
    expect(hasErrorOn(errors, 'en')).toBe(true);
  });
});
