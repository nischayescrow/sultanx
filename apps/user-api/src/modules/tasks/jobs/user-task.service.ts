import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DeleteAccReqService } from '@/modules/delete-acc-req/delete-acc-req.service';
import { UserService } from '@/modules/user/user.service';
import { DeleteAccReqStatus } from '@/modules/delete-acc-req/schema/delete-acc-req.schema';

@Injectable()
export class UserTaskService {
  private readonly logger = new Logger(UserTaskService.name);

  constructor(
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly delAccService: DeleteAccReqService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /**
   * Every minute: due account-deletion requests.
   * Order: claim DELETING → logout/session revoke → block → purge steps → COMPLETED or retry.
   */
  @Interval(60 * 1000)
  async processPendingAccDeletions() {
    const requests = await this.delAccService.findAllPendingReq();

    if (!requests || requests.length < 1) {
      return;
    }

    this.logger.log(
      `processPendingAccDeletions: ${requests.length} request(s)`,
    );

    for (const req of requests) {
      const reqId = String(req._id);
      const userId = String(req.userId);

      try {
        // Decided once, before the purge blocks the account, so a banned
        // Captain's board rows are not shown again (Legal Rule 3).
        const boardUnhide =
          req.boardUnhide ??
          (req.attempts
            ? undefined
            : await this.userService.boardUnhideAtPurgeStart(userId));

        await this.delAccService.updateById(reqId, {
          status: DeleteAccReqStatus.DELETING,
          attempts: (req.attempts ?? 0) + 1,
          lastAttemptAt: new Date(),
          boardUnhide,
        });

        // Logout / kill session, then soft-block, then data wipe.
        await this.userService.prepareUserForPurge(userId);

        const result = await this.userService.deleteUserAllData(
          userId,
          req.completedSteps ?? [],
          { boardUnhide },
        );

        if (result.done) {
          await this.delAccService.updateById(reqId, {
            status: DeleteAccReqStatus.COMPLETED,
            completedSteps: result.completedSteps,
            deletedAt: new Date(),
            lastError: null,
          });
          
          this.logger.log(
            `Account purge completed user=${userId} req=${reqId}`,
          );
        } else {
          await this.delAccService.updateById(reqId, {
            status: DeleteAccReqStatus.DELETING,
            completedSteps: result.completedSteps,
            lastError: result.error
              ? `${result.failedStep}: ${result.error}`
              : (result.failedStep ?? 'unknown'),
          });
          this.logger.warn(
            `Account purge incomplete user=${userId} step=${result.failedStep} — will retry`,
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `processPendingAccDeletions failed req=${reqId} user=${userId}: ${message}`,
        );
        try {
          await this.delAccService.updateById(reqId, {
            status: DeleteAccReqStatus.DELETING,
            lastError: message,
            lastAttemptAt: new Date(),
          });
        } catch (updateError) {
          this.logger.error(
            `Failed to persist purge error for req=${reqId}: ${updateError}`,
          );
        }
      }
    }
  }
}
