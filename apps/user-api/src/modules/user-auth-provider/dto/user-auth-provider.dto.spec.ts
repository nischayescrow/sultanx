import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateUserAuthProviderDto,
  UpdateUserAuthProviderDto,
} from './user-auth-provider.dto';
import {
  AuthProviderStatus,
  AuthType,
} from '../schemas/user-auth-provider.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('UserAuthProvider DTOs (unit)', () => {
  const valid = {
    userId: MONGO,
    authType: AuthType.GUEST,
    authId: 'guest-xyz',
    status: AuthProviderStatus.ACTIVE,
  };

  it('CreateUserAuthProviderDto accepts valid payload', async () => {
    const errors = await validateDto(CreateUserAuthProviderDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateUserAuthProviderDto rejects invalid authType', async () => {
    const errors = await validateDto(CreateUserAuthProviderDto, {
      ...valid,
      authType: 99,
    });
    expect(hasErrorOn(errors, 'authType')).toBe(true);
  });

  it('CreateUserAuthProviderDto requires authId', async () => {
    const { authId: _, ...rest } = valid;
    const errors = await validateDto(CreateUserAuthProviderDto, rest);
    expect(hasErrorOn(errors, 'authId')).toBe(true);
  });

  it('UpdateUserAuthProviderDto accepts partial', async () => {
    const errors = await validateDto(UpdateUserAuthProviderDto, {
      status: AuthProviderStatus.DISABLED,
    });
    expect(errors).toHaveLength(0);
  });
});
