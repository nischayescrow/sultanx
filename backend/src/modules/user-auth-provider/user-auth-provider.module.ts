import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserAuthProviderService } from './user-auth-provider.service';
import {
  UserAuthProvider,
  UserAuthProviderSchema,
} from './schemas/user-auth-provider.schema';
import { UserAuthProviderRepository } from './repositories/user-auth-provider.repository';
import { UserModule } from '../user/user.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: UserAuthProvider.name, schema: UserAuthProviderSchema },
    ]),
    forwardRef(() => UserModule),
  ],
  providers: [UserAuthProviderService, UserAuthProviderRepository],
  exports: [UserAuthProviderService],
})
export class UserAuthProviderModule {}
