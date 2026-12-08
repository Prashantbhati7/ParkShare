import { createHmac, timingSafeEqual } from 'crypto';
import { Payout, PayoutStatus } from '../utils/contracts/index';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface RazorpayRouteConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  accountId: string;
}

export interface RazorpayContact {
  id: string;
  entity: string;
  name: string;
  email: string;
  contact: string;
  type: 'vendor' | 'customer' | 'employee' | 'other';
  reference_id: string;
  batch_id: string | null;
  active: boolean;
  created_at: number;
}

export interface RazorpayFundAccount {
  id: string;
  entity: string;
  contact_id: string;
  account_type: 'bank_account' | 'vpa' | 'card';
  bank_account?: {
    name: string;
    ifsc: string;
    account_number: string;
  };
  vpa?: {
    address: string;
  };
  card?: {
    name: string;
    network: string;
    type: string;
    issuer: string;
    last4: string;
    international: boolean;
    emi: boolean;
  };
  active: boolean;
  created_at: number;
}

export interface RazorpayPayout {
  id: string;
  entity: string;
  fund_account_id: string;
  amount: number;
  currency: string;
  mode: 'IMPS' | 'NEFT' | 'RTGS' | 'UPI';
  purpose: string;
  reference_id: string;
  status: 'pending' | 'processing' | 'processed' | 'failed' | 'reversed';
  failure_reason: string | null;
  fees: number;
  tax: number;
  utm: string | null;
  created_at: number;
  processed_at: number | null;
}

export interface RazorpayWebhookEvent {
  entity: string;
  account_id: string;
  event: string;
  contains: string[];
  payload: {
    payout?: {
      entity: RazorpayPayout;
    };
    contact?: {
      entity: RazorpayContact;
    };
    fund_account?: {
      entity: RazorpayFundAccount;
    };
  };
}

export class RazorpayRouteAdapter {
  private config: RazorpayRouteConfig;
  private baseUrl = 'https://api.razorpay.com/v1';

  constructor(config: RazorpayRouteConfig) {
    this.config = config;
  }

  private getAuthHeader(): string {
    return `Basic ${Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString('base64')}`;
  }

  private async request<T>(method: string, path: string, body?: any): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const response = await fetch(url, {
      method,
      headers: {
        'Authorization': this.getAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`Razorpay Route API error: ${response.status} ${JSON.stringify(error)}`);
    }

    return response.json() as Promise<T>;
  }

  async createContact(params: {
    name: string;
    email: string;
    contact: string;
    type: 'vendor' | 'customer' | 'employee' | 'other';
    reference_id: string;
    notes?: Record<string, string>;
  }): Promise<RazorpayContact> {
    return this.request<RazorpayContact>('POST', '/contacts', {
      ...params,
      type: 'vendor',
    });
  }

  async fetchContact(contactId: string): Promise<RazorpayContact> {
    return this.request<RazorpayContact>('GET', `/contacts/${contactId}`);
  }

  async createFundAccount(params: {
    contact_id: string;
    account_type: 'bank_account' | 'vpa';
    bank_account?: {
      name: string;
      ifsc: string;
      account_number: string;
    };
    vpa?: {
      address: string;
    };
  }): Promise<RazorpayFundAccount> {
    return this.request<RazorpayFundAccount>('POST', '/fund_accounts', params);
  }

  async fetchFundAccount(fundAccountId: string): Promise<RazorpayFundAccount> {
    return this.request<RazorpayFundAccount>('GET', `/fund_accounts/${fundAccountId}`);
  }

  async createPayout(params: {
    account_number: string; // Razorpay Route account ID
    fund_account_id: string;
    amount: number; // in paise
    currency: 'INR';
    mode: 'IMPS' | 'NEFT' | 'RTGS' | 'UPI';
    purpose: 'payout' | 'refund' | 'cashback' | 'winnings' | 'salary' | 'vendor_bill';
    reference_id: string;
    narration?: string;
    notes?: Record<string, string>;
  }): Promise<RazorpayPayout> {
    return this.request<RazorpayPayout>('POST', '/payouts', {
      account_number: params.account_number,
      fund_account_id: params.fund_account_id,
      amount: params.amount,
      currency: params.currency,
      mode: params.mode,
      purpose: params.purpose,
      reference_id: params.reference_id,
      narration: params.narration,
      notes: params.notes,
    });
  }

  async fetchPayout(payoutId: string): Promise<RazorpayPayout> {
    return this.request<RazorpayPayout>('GET', `/payouts/${payoutId}`);
  }

  async fetchPayouts(options: {
    from?: number;
    to?: number;
    status?: string;
    count?: number;
    skip?: number;
  }): Promise<{ entity: string; count: number; items: RazorpayPayout[] }> {
    const searchParams = new URLSearchParams();
    if (options.from) searchParams.append('from', options.from.toString());
    if (options.to) searchParams.append('to', options.to.toString());
    if (options.status) searchParams.append('status', options.status);
    if (options.count) searchParams.append('count', options.count.toString());
    if (options.skip) searchParams.append('skip', options.skip.toString());
    
    return this.request<{ entity: string; count: number; items: RazorpayPayout[] }>(
      'GET',
      `/payouts?${searchParams.toString()}`
    );
  }

  verifyWebhookSignature(payload: string | Buffer, signature: string): boolean {
    if (!signature || !/^[0-9a-fA-F]+$/.test(signature) || signature.length % 2 !== 0) {
      return false;
    }

    const expectedSignature = createHmac('sha256', this.config.webhookSecret)
      .update(payload)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'hex');
    const expectedBuf = Buffer.from(expectedSignature, 'hex');

    if (sigBuf.length !== expectedBuf.length || sigBuf.length === 0) {
      return false;
    }

    return timingSafeEqual(sigBuf, expectedBuf);
  }

  /**
   * Verify webhook signature BEFORE parsing JSON
   */
  parseWebhook(
    rawPayload: string | Buffer,
    signature: string
  ): { event: RazorpayWebhookEvent | null; valid: boolean } {
    const valid = this.verifyWebhookSignature(rawPayload, signature);
    if (!valid) {
      return { event: null, valid: false };
    }

    const payloadStr = Buffer.isBuffer(rawPayload) ? rawPayload.toString('utf8') : rawPayload;
    try {
      const payload = JSON.parse(payloadStr) as RazorpayWebhookEvent;
      return { event: payload, valid: true };
    } catch {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid webhook JSON payload');
    }
  }

  mapPayoutStatus(razorpayStatus: string): PayoutStatus {
    switch (razorpayStatus) {
      case 'pending':
        return 'SCHEDULED';
      case 'processing':
        return 'PROCESSING';
      case 'processed':
        return 'PAID';
      case 'failed':
        return 'FAILED';
      case 'reversed':
        return 'REVERSED';
      default:
        return 'SCHEDULED';
    }
  }
}

export function createRazorpayRouteAdapter(config: {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  accountId: string;
}): RazorpayRouteAdapter {
  return new RazorpayRouteAdapter({
    keyId: config.keyId,
    keySecret: config.keySecret,
    webhookSecret: config.webhookSecret,
    accountId: config.accountId,
  });
}