import { Test, TestingModule } from '@nestjs/testing';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';

describe('WalletController', () => {
  let controller: WalletController;

  const mockService = {
    getBalances: jest.fn(),
    getTransactions: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [WalletController],
      providers: [{ provide: WalletService, useValue: mockService }],
    }).compile();

    controller = module.get(WalletController);
  });

  it('GET /wallet delegates to service', async () => {
    mockService.getBalances.mockResolvedValue({
      data: { totalRc: 0, totalRg: 0, totalCoins: 0, totalTickets: 0 },
    });

    const req = { user: 'user-1' } as any;
    await controller.getWallet(req);

    expect(mockService.getBalances).toHaveBeenCalledWith('user-1');
  });

  it('GET /wallet/transactions delegates to service', async () => {
    mockService.getTransactions.mockResolvedValue({ data: [], total: 0 });

    const req = { user: 'user-1' } as any;
    await controller.getTransactions(req, { limit: 10, page: 0 });

    expect(mockService.getTransactions).toHaveBeenCalledWith('user-1', {
      limit: 10,
      page: 0,
    });
  });
});
