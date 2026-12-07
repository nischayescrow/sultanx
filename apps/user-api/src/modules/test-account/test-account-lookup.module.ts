import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  IapPurchase,
  IapPurchaseSchema,
} from '../iap/schemas/iap-purchase.schema';
import {
  Subscription,
  SubscriptionSchema,
} from '../iap/schemas/subscription.schema';
import { User, UserSchema } from '../user/schemas/user.schema';
import { TestAccountLookup } from './test-account.lookup';

/** M26d: the read-only test-account lookup (models only, so no module cycles). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: IapPurchase.name, schema: IapPurchaseSchema },
      { name: Subscription.name, schema: SubscriptionSchema },
    ]),
  ],
  providers: [TestAccountLookup],
  exports: [TestAccountLookup],
})
export class TestAccountLookupModule {}
