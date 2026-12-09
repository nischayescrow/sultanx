import { AnalyticsModule } from './analytics.module';

describe('AnalyticsModule purge step (Nischay Q4 / review #6)', () => {
  it("account deletion sends its crew events, drops the Captain's other queued GA4 events, then deletes the rows", async () => {
    const steps = new Map<string, (ctx: { userId: string }) => unknown>();
    const order: string[] = [];
    const purge = {
      register: (name: string, fn: (ctx: { userId: string }) => unknown) =>
        steps.set(name, fn),
    };
    const identity = {
      deleteByUserId: jest.fn((id: string) => {
        order.push(`delete:${id}`);
        return Promise.resolve({ deletedCount: 1 });
      }),
    };
    const ga4 = {
      sendDeletionEvents: jest.fn((id: string) => {
        order.push(`send-deletion:${id}`);
        return Promise.resolve(1);
      }),
      dropUser: jest.fn((id: string) => {
        order.push(`drop:${id}`);
        return 2;
      }),
    };
    new AnalyticsModule(
      purge as never,
      identity as never,
      ga4 as never,
    ).onModuleInit();

    await steps.get('analytics')!({ userId: 'u1' });
    // EV-025: the deletion's crew events first, while the instance ID exists.
    expect(order).toEqual(['send-deletion:u1', 'drop:u1', 'delete:u1']);
  });
});
