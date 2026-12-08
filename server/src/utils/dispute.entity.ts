import { DisputeStatus, DisputeCategory } from './contracts/index';

export type { DisputeStatus, DisputeCategory };
export type DisputeStatusType = DisputeStatus;
export type DisputeCategoryType = DisputeCategory;

export interface Dispute {
  id: string;
  bookingId: string;
  raisedBy: string;
  againstUserId: string;
  category: DisputeCategoryType;
  description: string;
  evidence: DisputeEvidence[];
  status: DisputeStatusType;
  resolution: DisputeResolution | null;
  mediatorId: string | null; // admin who resolved
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}

export interface DisputeEvidence {
  type: 'photo' | 'document' | 'screenshot' | 'chat_log' | 'other';
  url: string;
  description: string;
  uploadedBy: string;
  uploadedAt: Date;
}

export interface DisputeResolution {
  decidedBy: string; // admin ID
  decision: DisputeDecision;
  reasoning: string;
  refundAmountPaise?: number;
  hostPenaltyPaise?: number;
  decidedAt: Date;
}

export type DisputeDecision =
  | 'REFUND_RENTER_FULL'
  | 'REFUND_RENTER_PARTIAL'
  | 'REFUND_HOST_FULL'
  | 'REFUND_HOST_PARTIAL'
  | 'NO_REFUND'
  | 'SPLIT_REFUND'
  | 'HOST_PENALTY';

export const DISPUTE_CATEGORIES = {
  OVERCHARGE: 'OVERCHARGE',
  SPOT_TAKEN: 'SPOT_TAKEN',
  LISTING_MISMATCH: 'LISTING_MISMATCH',
  DAMAGE_CLAIM: 'DAMAGE_CLAIM',
  NO_SHOW: 'NO_SHOW',
  EARLY_TERMINATION: 'EARLY_TERMINATION',
  UNAUTHORIZED_ACCESS: 'UNAUTHORIZED_ACCESS',
  OTHER: 'OTHER',
} as const;

export const DISPUTE_STATUS_TRANSITIONS: Record<string, string[]> = {
  OPEN: ['UNDER_REVIEW', 'RESOLVED_RENTER', 'RESOLVED_HOST', 'RESOLVED_SPLIT'],
  UNDER_REVIEW: ['RESOLVED_RENTER', 'RESOLVED_HOST', 'RESOLVED_SPLIT', 'OPEN'],
  RESOLVED_RENTER: [],
  RESOLVED_HOST: [],
  RESOLVED_SPLIT: [],
};

export function isValidDisputeTransition(from: string, to: string): boolean {
  const transitions = DISPUTE_STATUS_TRANSITIONS[from];
  return transitions?.includes(to) ?? false;
}

export function isTerminalDisputeStatus(status: string): boolean {
  return ['RESOLVED_RENTER', 'RESOLVED_HOST', 'RESOLVED_SPLIT'].includes(status);
}

export interface DisputeFilters {
  status?: string;
  category?: string;
  raisedBy?: string;
  againstUserId?: string;
  participantId?: string;
  bookingId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

export interface DisputeSummary {
  total: number;
  open: number;
  underReview: number;
  resolved: number;
  avgResolutionTimeHours: number;
  byCategory: Record<string, number>;
}