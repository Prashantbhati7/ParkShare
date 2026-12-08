import { PayoutStatus } from './contracts/index';

export type { PayoutStatus };
export type PayoutStatusType = PayoutStatus;

export interface Payout {
  id: string;
  hostId: string;
  bookingId: string;
  amountPaise: number;
  status: PayoutStatusType;
  eligibleAt: Date;
  providerRef: string | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PayoutBatch {
  id: string;
  payouts: Payout[];
  totalAmountPaise: number;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'PARTIALLY_FAILED' | 'FAILED';
  scheduledFor: Date;
  processedAt: Date | null;
  createdAt: Date;
}

export interface HostEarnings {
  hostId: string;
  totalEarnedPaise: number;
  pendingPaise: number;
  availablePaise: number;
  paidOutPaise: number;
  nextPayoutEligibleAt: Date | null;
  nextPayoutAmountPaise: number;
}

export const PAYOUT_STATUS_TRANSITIONS: Record<PayoutStatusType, string[]> = {
  SCHEDULED: ['ELIGIBLE', 'FAILED'],
  ELIGIBLE: ['PROCESSING', 'ON_HOLD'],
  PROCESSING: ['PAID', 'FAILED', 'ON_HOLD'],
  PAID: ['REVERSED'],
  FAILED: ['SCHEDULED'],
  ON_HOLD: ['ELIGIBLE', 'FAILED'],
  REVERSED: [],
};

export function isValidPayoutTransition(from: PayoutStatusType, to: PayoutStatusType): boolean {
  return PAYOUT_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminalPayoutStatus(status: PayoutStatusType): boolean {
  return ['PAID', 'REVERSED'].includes(status);
}

export function isProcessingPayoutStatus(status: PayoutStatusType): boolean {
  return ['PROCESSING', 'ELIGIBLE'].includes(status);
}

/**
 * Payouts become eligible at T+1 (next business day) after booking completion
 */
export function calculatePayoutEligibility(completedAt: Date): Date {
  const eligible = new Date(completedAt);
  eligible.setDate(eligible.getDate() + 1);
  
  const day = eligible.getDay();
  if (day === 0) {
    eligible.setDate(eligible.getDate() + 1);
  } else if (day === 6) {
    eligible.setDate(eligible.getDate() + 2);
  }
  
  // 9 AM IST
  eligible.setHours(9, 0, 0, 0);
  
  return eligible;
}

export function isBusinessDay(date: Date): boolean {
  const day = date.getDay();
  return day >= 1 && day <= 5;
}

export function getNextBusinessDay(date: Date): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  
  while (!isBusinessDay(next)) {
    next.setDate(next.getDate() + 1);
  }
  
  return next;
}

export const PAYOUT_LIMITS = {
  MIN_PAYOUT_PAISE: 10000, // ₹100 minimum
  MAX_PAYOUT_PAISE: 10000000, // ₹1L per payout (per transaction limit)
  DAILY_LIMIT_PAISE: 50000000, // ₹5L daily limit per host
};