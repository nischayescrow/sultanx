import { Injectable, NotFoundException } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

@Injectable()
export class TasksService {
  constructor(private readonly schedulerRegistry: SchedulerRegistry) {}

  getCronJobStatus(name: string): { exists: boolean; isActive: boolean } {
    try {
      const job = this.schedulerRegistry.getCronJob(name);

      return {
        exists: true,
        isActive: (job as any).running ?? true,
      };
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      } else {
        return {
          exists: false,
          isActive: false,
        };
      }
    }
  }

  createCronJob(
    name: string,
    cronTime: Date | string,
    callBack: () => void,
  ): { success: boolean; message: string } {
    try {
      const job = new CronJob(cronTime, callBack);

      this.schedulerRegistry.addCronJob(name, job);

      job.start();

      return {
        success: true,
        message: `Cron job created and started`,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  deleteCronJob(name: string) {
    try {
      // this.schedulerRegistry.getCronJob(name).stop();
      this.schedulerRegistry.deleteCronJob(name);

      return {
        success: true,
        message: `Cron job stopped and deleted`,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
