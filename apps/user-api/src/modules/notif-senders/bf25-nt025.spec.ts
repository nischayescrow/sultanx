import { CrewJoinRequestService } from '@/modules/crew-join-request/crew-join-request.service';
import { FriendsService } from '@/modules/friend-req/friends.service';
import {
  NotifTriggerService,
  socialInviteTarget,
} from '@/modules/notif/notif-trigger.service';

/**
 * BF25 · NT-025 'You're invited' (Notifications Catalog / Triggers / Copy):
 * a friend request or crew invite reaching an offline Captain is pushed; an
 * online one gets the in-game card only.
 */

const SENDER = '507f1f77bcf86cd799439011';
const TARGET = '507f1f77bcf86cd799439012';

describe('BF25 NT-025 copy and push', () => {
  it('{crew_or_friends}: the crew name, else "their Crew"; "their friends list"', () => {
    expect(socialInviteTarget('friends')).toBe('their friends list');
    expect(socialInviteTarget('crew', ' Oasis Riders ')).toBe('Oasis Riders');
    expect(socialInviteTarget('crew', '')).toBe('their Crew');
  });

  it('push: one per invite (`invite:<id>`); a crew invite opens the Crew screen', async () => {
    const send = { enqueue: jest.fn(async () => undefined) };
    const trigger = new NotifTriggerService(
      send as never,
      {} as never,
      {} as never,
    );
    await trigger.socialInvite({
      userId: TARGET,
      inviteId: 'inv-1',
      name: 'Zain Drift',
      kind: 'crew',
      crewName: 'Oasis Riders',
    });
    expect(send.enqueue).toHaveBeenCalledWith({
      userId: TARGET,
      nt: 'NT-025',
      variant: 'A',
      triggerRef: 'invite:inv-1',
      vars: { name: 'Zain Drift', crew_or_friends: 'Oasis Riders' },
      deeplink: 'sultanx://crew',
    });
  });
});

describe('BF25 NT-025 friend request', () => {
  function make(online: string[]) {
    const redis = { getConnectedUserIds: jest.fn(async () => online) };
    const users = {
      findFullNamesByIds: jest.fn(
        async () => new Map([[SENDER, 'Zain Drift']]),
      ),
    };
    const notif = { socialInvite: jest.fn(async () => undefined) };
    const svc = new FriendsService(
      {} as never,
      {} as never,
      {} as never,
      users as never,
      {} as never,
      {} as never,
      {} as never,
      redis as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      notif as never,
    );
    const run = (
      svc as unknown as {
        inviteIfOffline(r: string, s: string, t: string): Promise<void>;
      }
    ).inviteIfOffline.bind(svc);
    return { run, notif, redis };
  }

  it('offline receiver: pushed with the sender name', async () => {
    const { run, notif } = make([]);
    await run('req-1', SENDER, TARGET);
    expect(notif.socialInvite).toHaveBeenCalledWith({
      userId: TARGET,
      inviteId: 'req-1',
      name: 'Zain Drift',
      kind: 'friends',
    });
  });

  it('online receiver: no push (the socket card shows)', async () => {
    const { run, notif } = make([TARGET]);
    await run('req-1', SENDER, TARGET);
    expect(notif.socialInvite).not.toHaveBeenCalled();
  });

  it('never throws into the request', async () => {
    const { run, redis } = make([]);
    redis.getConnectedUserIds.mockRejectedValue(new Error('redis down'));
    await expect(run('req-1', SENDER, TARGET)).resolves.toBeUndefined();
  });
});

describe('BF25 NT-025 crew invite', () => {
  function make(online: string[]) {
    const redis = { getConnectedUserIds: jest.fn(async () => online) };
    const users = {
      findFullNamesByIds: jest.fn(
        async () => new Map([[SENDER, 'Zain Drift']]),
      ),
    };
    const notif = { socialInvite: jest.fn(async () => undefined) };
    const crewService = {
      findCardsByIds: jest.fn(async () => []),
      seasonRanks: jest.fn(async () => new Map()),
    };
    const crewConfig = { getActive: jest.fn(async () => ({ maxMembers: 30 })) };
    const svc = new CrewJoinRequestService(
      {} as never,
      {} as never,
      crewService as never,
      users as never,
      {} as never,
      crewConfig as never,
      {} as never,
      {} as never,
      redis as never,
      {} as never,
      {} as never,
      notif as never,
    );
    const run = (
      svc as unknown as {
        notifyInviteReceived(
          target: string,
          crewId: string,
          requestId: string,
          createdAt: Date | undefined,
          crewName: string,
          invitedBy: string,
        ): Promise<void>;
      }
    ).notifyInviteReceived.bind(svc);
    return { run, notif, crewService };
  }

  it('offline target: pushed with the inviter and the crew name', async () => {
    const { run, notif, crewService } = make([]);
    await run(TARGET, 'crew-1', 'inv-1', undefined, 'Oasis Riders', SENDER);
    expect(notif.socialInvite).toHaveBeenCalledWith({
      userId: TARGET,
      inviteId: 'inv-1',
      name: 'Zain Drift',
      kind: 'crew',
      crewName: 'Oasis Riders',
    });
    expect(crewService.findCardsByIds).not.toHaveBeenCalled();
  });

  it('online target: the socket card path, no push', async () => {
    const { run, notif } = make([TARGET]);
    await run(TARGET, 'crew-1', 'inv-1', undefined, 'Oasis Riders', SENDER);
    expect(notif.socialInvite).not.toHaveBeenCalled();
  });
});
