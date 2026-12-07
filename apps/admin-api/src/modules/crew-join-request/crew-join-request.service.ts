import { Injectable } from '@nestjs/common';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';

@Injectable()
export class CrewJoinRequestService {
  constructor(private readonly requestRepo: CrewJoinRequestRepository) {}

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.requestRepo.deleteByCrewId(crewId);
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.requestRepo.deleteByUserId(userId);
  }
}
