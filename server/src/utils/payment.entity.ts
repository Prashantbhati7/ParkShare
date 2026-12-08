import { PaymentStatus, RefundStatus } from './contracts/index';

export type PaymentStatusType = PaymentStatus;
export type RefundStatusType = RefundStatus;

export interface Payment {
  id: string;
  bookingId: string;
  provider: string; // 'RAZORPAY'
  providerOrderId: string;
  providerPaymentId: string | null;
  amountPaise: number;
  currency: string; // 'INR'
  status: PaymentStatusType;
  method: string | null; // card, upi, netbanking, wallet
  failureCode: string | null;
  capturedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Refund {
  id: string;
  paymentId: string;
  bookingId: string;
  amountPaise: number;
  reason: string;
  providerRefundId: string | null;
  status: RefundStatusType;
  idempotencyKey: string;
  createdAt: Date;
}

export interface WebhookEvent {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  payload: Record<string, any>;
  signatureValid: boolean;
  processedAt: Date | null;
  error: string | null;
  receivedAt: Date;
}

export interface LedgerEntry {
  id: number;
  bookingId: string | null;
  txId: string;
  account: LedgerAccount;
  amountPaise: number; // signed
  createdAt: Date;
}

export type LedgerAccount = 
  | 'RENTER_PAYMENT'
  | 'PLATFORM_FEE'
  | 'GST_PAYABLE'
  | 'HOST_PAYABLE'
  | 'REFUND'
  | 'PAYOUT';

export interface PaymentOrder {
  orderId: string;
  keyId: string;
  amount: number; // paise
  currency: string;
}

export const PAYMENT_TRANSITIONS: Record<PaymentStatusType, string[]> = {
  CREATED: ['CAPTURED', 'FAILED'],
  CAPTURED: ['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
  FAILED: [],
  REFUND_PENDING: ['PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED'],
  PARTIALLY_REFUNDED: ['REFUNDED'],
  REFUNDED: [],
};

export function isValidPaymentTransition(from: PaymentStatusType, to: PaymentStatusType): boolean {
  return PAYMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminalPaymentStatus(status: PaymentStatusType): boolean {
  return ['FAILED', 'REFUNDED'].includes(status);
}

export function isRefundTerminalStatus(status: RefundStatusType): boolean {
  return ['PROCESSED', 'FAILED'].includes(status);
}

/**
 * Ledger Account Definitions (double-entry-lite)
 * Each transaction must balance: sum of amounts per tx_id = 0
 */
export const LEDGER_ACCOUNTS = {
  RENTER_PAYMENT: 'RENTER_PAYMENT',     // +ve: money from renter
  PLATFORM_FEE: 'PLATFORM_FEE',         // -ve: platform revenue
  GST_PAYABLE: 'GST_PAYABLE',           // -ve: tax liability
  HOST_PAYABLE: 'HOST_PAYABLE',         // -ve: money owed to host
  REFUND: 'REFUND',                     // +ve: money returned to renter
  PAYOUT: 'PAYOUT',                     // +ve: money paid out to host
} as const;

export interface PaymentLedgerInput {
  bookingId: string;
  txId: string;
  priceSnapshot: {
    baseMinor: number;
    serviceFeeMinor: number;
    gstMinor: number;
    totalMinor: number;
    lines: Array<{ name: string; amountMinor: number; type: string }>;
  };
}

export function createPaymentLedgerEntries(input: PaymentLedgerInput): Array<{ bookingId: string; txId: string; account: LedgerAccount; amountPaise: number }> {
  const { bookingId, txId, priceSnapshot } = input;
  const entries: Array<{ bookingId: string; txId: string; account: LedgerAccount; amountPaise: number }> = [];

  // Renter payment (positive - money coming in)
  entries.push({
    bookingId,
    txId,
    account: 'RENTER_PAYMENT',
    amountPaise: priceSnapshot.totalMinor,
  });

  // Platform fee (negative - platform revenue)
  if (priceSnapshot.serviceFeeMinor > 0) {
    entries.push({
      bookingId,
      txId,
      account: 'PLATFORM_FEE',
      amountPaise: -priceSnapshot.serviceFeeMinor,
    });
  }

  // GST payable (negative - tax liability)
  if (priceSnapshot.gstMinor > 0) {
    entries.push({
      bookingId,
      txId,
      account: 'GST_PAYABLE',
      amountPaise: -priceSnapshot.gstMinor,
    });
  }

  // Host payable (negative - money owed to host)
  // host_payout = total - service_fee - gst (from pricing calculation)
  const hostPayoutPaise = priceSnapshot.totalMinor - priceSnapshot.serviceFeeMinor - priceSnapshot.gstMinor;
  if (hostPayoutPaise > 0) {
    entries.push({
      bookingId,
      txId,
      account: 'HOST_PAYABLE',
      amountPaise: -hostPayoutPaise,
    });
  }

  const sum = entries.reduce((acc, e) => acc + e.amountPaise, 0);
  if (sum !== 0) {
    throw new Error(`Ledger entries don't balance: sum = ${sum}`);
  }

  return entries;
}

export interface RefundLedgerInput {
  bookingId: string;
  txId: string;
  refundAmountPaise: number;
  refundBreakdown: {
    baseRefundPaise: number;
    feeRefundPaise: number;
    gstRefundPaise: number;
  };
}

export function createRefundLedgerEntries(input: RefundLedgerInput): Array<{ bookingId: string; txId: string; account: LedgerAccount; amountPaise: number }> {
  const { bookingId, txId, refundAmountPaise, refundBreakdown } = input;
  const entries: Array<{ bookingId: string; txId: string; account: LedgerAccount; amountPaise: number }> = [];

  // Refund to renter (negative - cash outflow from platform)
  entries.push({
    bookingId,
    txId,
    account: 'REFUND',
    amountPaise: -refundAmountPaise,
  });

  // Platform fee refund (positive - reversing platform revenue)
  if (refundBreakdown.feeRefundPaise > 0) {
    entries.push({
      bookingId,
      txId,
      account: 'PLATFORM_FEE',
      amountPaise: refundBreakdown.feeRefundPaise,
    });
  }

  // GST refund (positive - reducing tax liability)
  if (refundBreakdown.gstRefundPaise > 0) {
    entries.push({
      bookingId,
      txId,
      account: 'GST_PAYABLE',
      amountPaise: refundBreakdown.gstRefundPaise,
    });
  }

  // Host payable refund (positive - reducing host payable liability)
  const hostRefundPaise = refundAmountPaise - refundBreakdown.feeRefundPaise - refundBreakdown.gstRefundPaise;
  if (hostRefundPaise > 0) {
    entries.push({
      bookingId,
      txId,
      account: 'HOST_PAYABLE',
      amountPaise: hostRefundPaise,
    });
  }

  const sum = entries.reduce((acc, e) => acc + e.amountPaise, 0);
  if (sum !== 0) {
    throw new Error(`Refund ledger entries don't balance: sum = ${sum}`);
  }

  return entries;
}

export interface PayoutLedgerInput {
  bookingId: string;
  txId: string;
  payoutAmountPaise: number;
}

export function createPayoutLedgerEntries(input: PayoutLedgerInput): Array<{ bookingId: string; txId: string; account: LedgerAccount; amountPaise: number }> {
  const { bookingId, txId, payoutAmountPaise } = input;

  return [
    {
      bookingId,
      txId,
      account: 'HOST_PAYABLE',
      amountPaise: payoutAmountPaise, // Positive - reducing liability
    },
    {
      bookingId,
      txId,
      account: 'PAYOUT',
      amountPaise: -payoutAmountPaise, // Negative - cash outflow
    },
  ];
}