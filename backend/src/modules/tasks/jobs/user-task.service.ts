import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { Cron, CronExpression, Interval } from '@nestjs/schedule';
import { DeleteAccReqService } from '@/modules/delete-acc-req/delete-acc-req.service';
import { UserService } from '@/modules/user/user.service';
import { DeleteAccReqStatus } from '@/modules/delete-acc-req/schema/delete-acc-req.schema';

@Injectable()
export class UserTaskService {
  constructor(
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly delAccService: DeleteAccReqService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /** Every minute: executes due account-deletion requests via user data wipe and status updates. */
  @Interval(60 * 1000)
  async processPendingAccDeletions() {
    const requests = await this.delAccService.findAllPendingReq();
    console.log(
      'Cron:processPendingAccDeletions Called! - requests: ',
      requests,
    );

    if (!requests || requests.length < 1) {
      return;
    }

    for (const req of requests) {
      try {
        await Promise.all([
          this.delAccService.updateById(String(req._id), {
            status: DeleteAccReqStatus.DELETING,
          }),
          this.userService.deleteUserAllData(String(req.userId)),
        ]);

        this.delAccService.updateById(String(req._id), {
          status: DeleteAccReqStatus.COMPLETED,
          deletedAt: new Date(Date.now()),
        });
      } catch (error) {
        console.log(error);
      }
    }
  }
}
