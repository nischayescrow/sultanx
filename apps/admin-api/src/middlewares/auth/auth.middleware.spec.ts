import { AuthMiddleware } from './auth.middleware';

describe('AuthMiddleware', () => {
  it('should be defined', () => {
    expect(new AuthMiddleware({} as never, {} as never, {} as never)).toBeDefined();
  });
});
