import { Test, TestingModule } from '@nestjs/testing';
import { RedisService } from '../redis/redis.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { UserService } from '../user/user.service';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        // The service's dependencies are stubbed: this only checks it can be built.
        { provide: UserService, useValue: {} },
        { provide: UserAuthProviderService, useValue: {} },
        { provide: TokenService, useValue: {} },
        { provide: RedisService, useValue: {} },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
