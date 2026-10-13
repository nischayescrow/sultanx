export enum WalletCurrency {
  RC = 'RC',
  RG = 'RG',
}

export enum WalletTrxnDirection {
  CREDIT = 'CREDIT',
  DEBIT = 'DEBIT',
}

export enum WalletSource {
  ADMIN = 'admin',
  STORE = 'store',
  AUCTION = 'auction',
  MATCH = 'match',
  REWARD = 'reward',
  IAP = 'iap',
  REFUND = 'refund',
}

export type WalletApplyParams = {
  userId: string;
  currency: WalletCurrency;
  amount: number;
  source: WalletSource;
  referenceType?: string;
  referenceId?: string;
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
};

export type WalletApplyResult = {
  transactionId: string;
  currency: WalletCurrency;
  direction: WalletTrxnDirection;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  idempotentReplay: boolean;
};

export type WalletBalances = {
  totalRc: number;
  totalRg: number;
  totalCoins: number;
  totalTickets: number;
};

export type WalletTransactionListItem = {
  id: string;
  currency: WalletCurrency;
  direction: WalletTrxnDirection;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  source: WalletSource;
  referenceType?: string;
  referenceId?: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
};
