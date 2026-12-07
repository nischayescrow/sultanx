import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserAuthProviderService } from './user-auth-provider.service';
import {
  UserAuthProvider,
  UserAuthProviderSchema,
} from './schemas/user-auth-provider.schema';
import { UserAuthProviderRepository } from './repositories/user-auth-provider.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: UserAuthProvider.name, schema: UserAuthProviderSchema },
    ]),
  ],
  providers: [UserAuthProviderService, UserAuthProviderRepository],
  exports: [UserAuthProviderService],
})
export class UserAuthProviderModule {}
