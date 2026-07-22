import { AuthMiddleware } from './auth.middleware';
import { TokenService } from '@/modules/auth/token.service';
import { AuthService } from '@/modules/auth/auth.service';

describe('AuthMiddleware', () => {
  it('should be defined', () => {
    const middleware = new AuthMiddleware(
      {} as TokenService,
      {} as AuthService,
    );
    expect(middleware).toBeDefined();
  });
});
