import { ConflictException } from '@nestjs/common';
import { CrewConfigService } from './crew-config.service';
import { CrewConfigStatus } from './schemas/crew-config.schema';

/** BF68 item 13: the only active crew settings can't be deleted or switched off. */
describe('CrewConfigService: last active config', () => {
  const row = (status: CrewConfigStatus) => ({
    _id: 'c1',
    status,
    maxMembers: 30,
    memberSeasonRankXpCap: 0,
    maxOfficers: 3,
    nameMinLength: 3,
    nameMaxLength: 20,
    tagMinLength: 2,
    tagMaxLength: 4,
    emblemIds: [1],
    maxOpenJoinRequests: 10,
    maxInvitesPerCrewPerDay: 10,
  });

  const build = (status: CrewConfigStatus, activeCount: number) => {
    const repo = {
      findById: jest.fn(async () => row(status)),
      countActive: jest.fn(async () => activeCount),
      deleteById: jest.fn(async () => undefined),
      updateById: jest.fn(async () => undefined),
      deactivateOthers: jest.fn(async () => undefined),
    };
    const redis = { del: jest.fn(async () => undefined) };
    const service = new CrewConfigService(repo as never, redis as never);
    return { service, repo };
  };

  it('refuses (409) to delete the only active one; nothing is deleted', async () => {
    const { service, repo } = build(CrewConfigStatus.ACTIVE, 1);
    const e = await service.deleteById('c1').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConflictException);
    expect((e as ConflictException).message).toContain(
      'only active crew settings',
    );
    expect(repo.deleteById).not.toHaveBeenCalled();
  });

  it('refuses (409) to switch the only active one off; nothing is written', async () => {
    const { service, repo } = build(CrewConfigStatus.ACTIVE, 1);
    await expect(
      service.update('c1', { status: CrewConfigStatus.INACTIVE }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.updateById).not.toHaveBeenCalled();
  });

  it('deleting an inactive one still works', async () => {
    const { service, repo } = build(CrewConfigStatus.INACTIVE, 1);
    await expect(service.deleteById('c1')).resolves.toMatchObject({
      message: 'Crew config deleted successfully',
    });
    expect(repo.deleteById).toHaveBeenCalledWith('c1');
  });

  it('with another active one (or when it stays active) nothing is refused', async () => {
    const two = build(CrewConfigStatus.ACTIVE, 2);
    await expect(two.service.deleteById('c1')).resolves.toBeDefined();
    const same = build(CrewConfigStatus.ACTIVE, 1);
    await expect(
      same.service.update('c1', { maxMembers: 40 }),
    ).resolves.toMatchObject({ message: 'Crew config updated successfully' });
    // Making another one active is the way to replace the old one.
    const other = build(CrewConfigStatus.INACTIVE, 1);
    await expect(
      other.service.update('c1', { status: CrewConfigStatus.ACTIVE }),
    ).resolves.toBeDefined();
    expect(other.repo.deactivateOthers).toHaveBeenCalledWith('c1');
  });
});
