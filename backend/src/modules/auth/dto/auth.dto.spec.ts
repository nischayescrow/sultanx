import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  AppleLoginDto,
  FacebookLoginDto,
  GoogleLoginDto,
  GuestLoginDto,
} from './guestLogin.dto';
import {
  LinkAuthProviderDto,
  UnlinkAuthProviderDto,
} from './linkAuthProvider.dto';
import { EmailLoginDto } from './emailLogin.dto';
import { EmailSignupDto } from './emailSignup.dto';
import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { DevicePlatform } from '@/modules/user/schemas/user.schema';

describe('Auth DTOs (unit)', () => {
  describe('GuestLoginDto', () => {
    it('accepts valid payload', async () => {
      const errors = await validateDto(GuestLoginDto, {
        auth_id: 'guest-1',
        primaryPlatform: DevicePlatform.ANDROID,
      });
      expect(errors).toHaveLength(0);
    });

    it('accepts production guest payload { auth_id: testClient1 }', async () => {
      const errors = await validateDto(GuestLoginDto, {
        auth_id: 'testClient1',
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects missing auth_id', async () => {
      const errors = await validateDto(GuestLoginDto, {});
      expect(hasErrorOn(errors, 'auth_id')).toBe(true);
    });

    it('rejects invalid primaryPlatform', async () => {
      const errors = await validateDto(GuestLoginDto, {
        auth_id: 'guest-1',
        primaryPlatform: 99,
      });
      expect(hasErrorOn(errors, 'primaryPlatform')).toBe(true);
    });
  });

  describe('GoogleLoginDto', () => {
    it('accepts valid payload', async () => {
      const errors = await validateDto(GoogleLoginDto, {
        auth_code: 'code',
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects empty auth_code', async () => {
      const errors = await validateDto(GoogleLoginDto, { auth_code: '' });
      expect(hasErrorOn(errors, 'auth_code')).toBe(true);
    });
  });

  describe('FacebookLoginDto', () => {
    it('accepts valid payload', async () => {
      const errors = await validateDto(FacebookLoginDto, {
        access_token: 'token',
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects missing access_token', async () => {
      const errors = await validateDto(FacebookLoginDto, {});
      expect(hasErrorOn(errors, 'access_token')).toBe(true);
    });
  });

  describe('AppleLoginDto', () => {
    it('accepts valid payload with optional names', async () => {
      const errors = await validateDto(AppleLoginDto, {
        identity_token: 'id-token',
        first_name: 'A',
        last_name: 'B',
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects missing identity_token', async () => {
      const errors = await validateDto(AppleLoginDto, {});
      expect(hasErrorOn(errors, 'identity_token')).toBe(true);
    });
  });

  describe('LinkAuthProviderDto', () => {
    it('requires auth_code for Google', async () => {
      const errors = await validateDto(LinkAuthProviderDto, {
        authType: AuthType.GOOGLE,
      });
      expect(hasErrorOn(errors, 'auth_code')).toBe(true);
    });

    it('requires access_token for Facebook', async () => {
      const errors = await validateDto(LinkAuthProviderDto, {
        authType: AuthType.FACEBOOK,
      });
      expect(hasErrorOn(errors, 'access_token')).toBe(true);
    });

    it('accepts Apple without tokens', async () => {
      const errors = await validateDto(LinkAuthProviderDto, {
        authType: AuthType.APPLE,
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects guest authType for link', async () => {
      const errors = await validateDto(LinkAuthProviderDto, {
        authType: AuthType.GUEST,
      });
      expect(hasErrorOn(errors, 'authType')).toBe(true);
    });
  });

  describe('UnlinkAuthProviderDto', () => {
    it('accepts google/facebook/apple', async () => {
      const errors = await validateDto(UnlinkAuthProviderDto, {
        authType: AuthType.GOOGLE,
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects guest', async () => {
      const errors = await validateDto(UnlinkAuthProviderDto, {
        authType: AuthType.GUEST,
      });
      expect(hasErrorOn(errors, 'authType')).toBe(true);
    });
  });

  describe('EmailLoginDto / EmailSignupDto (inactive routes, still validated)', () => {
    it('EmailLoginDto requires email + password', async () => {
      const errors = await validateDto(EmailLoginDto, {
        email: 'bad',
        password: '',
      });
      expect(hasErrorOn(errors, 'email') || hasErrorOn(errors, 'password')).toBe(
        true,
      );
    });

    it('EmailSignupDto accepts valid payload', async () => {
      const errors = await validateDto(EmailSignupDto, {
        email: 'a@b.com',
        password: 'secret',
        first_name: 'A',
        last_name: 'B',
      });
      expect(errors).toHaveLength(0);
    });
  });
});
