import { Controller } from '@nestjs/common';
import { UserAuthProviderService } from './user-auth-provider.service';

@Controller('user-auth-provider')
export class UserAuthProviderController {
  constructor(
    private readonly userAuthProviderService: UserAuthProviderService,
  ) {}
}
