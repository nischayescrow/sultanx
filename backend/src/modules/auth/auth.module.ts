import { forwardRef, Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from '../user/user.module';
import { MongooseModule } from '@nestjs/mongoose';
import { TokenService } from './token.service';
import { PlayerlevelModule } from '../playerlevel/playerlevel.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';

@Module({
  imports: [
    UserModule,
    forwardRef(() => PlayerlevelModule),
    DeleteAccReqModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, TokenService],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
