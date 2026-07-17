import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserAuthProviderRepository } from './repositories/user-auth-provider.repository';
import {
  UserAuthProvider,
  UserAuthProviderSchema,
} from './schemas/user-auth-provider.schema';
import { UserAuthProviderService } from './user-auth-provider.service';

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
