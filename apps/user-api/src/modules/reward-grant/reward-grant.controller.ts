import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '../user/schemas/user.schema';
import { AchievementRewardService } from './achievement-reward.service';

@Controller('reward-grant')
export class RewardGrantController {
  constructor(private readonly achievements: AchievementRewardService) {}

  /**
   * ADM-46: players who reached each achievement tier, the tier RC and the
   * title ids missing from the Item catalog. Read only, not audited.
   */
  @Get('admin/achievement-stats')
  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @HttpCode(HttpStatus.OK)
  async achievementStats() {
    return { data: await this.achievements.adminStats() };
  }
}
