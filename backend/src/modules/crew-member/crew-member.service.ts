import { Injectable } from '@nestjs/common';
import { MongoEntity } from '@/types/common.type';
import { CrewMemberRepository } from './repositories/crew-member.repository';
import { CrewMember, CrewRole } from './schemas/crew-member.schema';

@Injectable()
export class CrewMemberService {
  constructor(private readonly memberRepo: CrewMemberRepository) {}

  async findCrewIdByUserId(userId: string): Promise<string | null> {
    const member = await this.memberRepo.findByUserId(userId);
    return member ? String(member.crewId) : null;
  }

  async findByUserId(userId: string): Promise<MongoEntity<CrewMember> | null> {
    return this.memberRepo.findByUserId(userId);
  }

  async listByCrew(crewId: string): Promise<MongoEntity<CrewMember>[]> {
    return this.memberRepo.findByCrewId(crewId);
  }

  async addLeader(crewId: string, userId: string): Promise<void> {
    await this.memberRepo.create({
      crewId,
      userId,
      role: CrewRole.LEADER,
    });
  }

  async setRole(userId: string, role: CrewRole): Promise<void> {
    await this.memberRepo.setRole(userId, role);
  }

  async removeMember(userId: string): Promise<void> {
    await this.memberRepo.deleteByUserId(userId);
  }

  async countOfficers(crewId: string): Promise<number> {
    return this.memberRepo.countByRole(crewId, CrewRole.OFFICER);
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.memberRepo.deleteByCrewId(crewId);
  }

  async findAllUserIds(crewId: string): Promise<string[]> {
    return this.memberRepo.findAllUserIds(crewId);
  }

  async findUserIdsAfter(
    crewId: string,
    afterUserId: string | null,
    limit: number,
  ): Promise<string[]> {
    return this.memberRepo.findUserIdsAfter(crewId, afterUserId, limit);
  }
}
