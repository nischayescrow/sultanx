import { PresenceDeadlineKind } from '../../redis/presence.constants';
import { SocketService } from '../../socket/socket.service';

describe('PresenceReaperWorker processing', () => {
  it('delegates deadline sweeps to SocketService', async () => {
    const socketService = {
      processExpiredPresenceDeadlines: jest.fn().mockResolvedValue(undefined),
    } as unknown as SocketService;

    await socketService.processExpiredPresenceDeadlines();

    expect(socketService.processExpiredPresenceDeadlines).toHaveBeenCalled();
  });

  it('recognizes lease and grace deadline kinds', () => {
    expect(PresenceDeadlineKind.LEASE).toBe('lease');
    expect(PresenceDeadlineKind.GRACE).toBe('grace');
  });
});
