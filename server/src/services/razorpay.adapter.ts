import { createHmac, timingSafeEqual } from 'crypto';
import { PaymentOrder, PaymentStatus, RefundStatus } from '../utils/contracts/index';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface RazorpayOrderResponse {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  offer_id: string | null;
  status: string;
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
}

export interface RazorpayPaymentResponse {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  status: string;
  order_id: string;
  invoice_id: string | null;
  international: boolean;
  method: string;
  amount_refunded: number;
  refund_status: string | null;
  captured: boolean;
  description: string;
  card_id: string | null;
  bank: string | null;
  wallet: string | null;
  vpa: string | null;
  email: string;
  contact: string;
  notes: Record<string, string>;
  fee: number;
  tax: number;
  error_code: string | null;
  error_description: string | null;
  error_source: string | null;
  error_step: string | null;
  error_reason: string | null;
  acquirer_data: Record<string, any>;
  created_at: number;
}

export interface RazorpayRefundResponse {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  payment_id: string;
  notes: Record<string, string>;
  receipt: string | null;
  status: string;
  speed_processed: string;
  speed_requested: string;
  created_at: number;
}

export interface RazorpayWebhookEvent {
  entity: string;
  account_id: string;
  event: string;
  contains: string[];
  payload: {
    payment: {
      entity: RazorpayPaymentResponse;
    };
    order?: {
      entity: RazorpayOrderResponse;
    };
  };
}

export class RazorpayAdapter {
  private config: RazorpayConfig;
  private baseUrl = 'https://api.razorpay.com/v1';

  constructor(config: RazorpayConfig) {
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
      throw new Error(`Razorpay API error: ${response.status} ${JSON.stringify(error)}`);
    }

    return response.json() as Promise<T>;
  }

  async createOrder(params: {
    amount: number; // paise
    currency: string;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<RazorpayOrderResponse> {
    return this.request<RazorpayOrderResponse>('POST', '/orders', {
      amount: params.amount,
      currency: params.currency,
      receipt: params.receipt,
      notes: params.notes,
    });
  }

  async fetchOrder(orderId: string): Promise<RazorpayOrderResponse> {
    return this.request<RazorpayOrderResponse>('GET', `/orders/${orderId}`);
  }

  async fetchPayment(paymentId: string): Promise<RazorpayPaymentResponse> {
    return this.request<RazorpayPaymentResponse>('GET', `/payments/${paymentId}`);
  }

  async capturePayment(paymentId: string, amount: number): Promise<RazorpayPaymentResponse> {
    return this.request<RazorpayPaymentResponse>('POST', `/payments/${paymentId}/capture`, {
      amount,
    });
  }

  async createRefund(params: {
    paymentId: string;
    amount: number; // paise
    notes?: Record<string, string>;
    receipt?: string;
  }): Promise<RazorpayRefundResponse> {
    return this.request<RazorpayRefundResponse>('POST', `/payments/${params.paymentId}/refund`, {
      amount: params.amount,
      notes: params.notes,
      receipt: params.receipt,
    });
  }

  async fetchRefund(refundId: string): Promise<RazorpayRefundResponse> {
    return this.request<RazorpayRefundResponse>('GET', `/refunds/${refundId}`);
  }

  // Used by reconciliation to find captured payments
  async fetchPaymentsForOrder(orderId: string): Promise<{ entity: string; count: number; items: RazorpayPaymentResponse[] }> {
    return this.request<{ entity: string; count: number; items: RazorpayPaymentResponse[] }>('GET', `/orders/${orderId}/payments`);
  }

  private verifyHmacHex(payload: string | Buffer, signature: string, secret: string): boolean {
    if (!signature || !secret || !/^[0-9a-fA-F]+$/.test(signature) || signature.length % 2 !== 0) {
      return false;
    }

    const expectedSignature = createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'hex');
    const expectedBuf = Buffer.from(expectedSignature, 'hex');

    if (sigBuf.length !== expectedBuf.length || sigBuf.length === 0) {
      return false;
    }

    return timingSafeEqual(sigBuf, expectedBuf);
  }

  verifyCheckoutSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean {
    if (!params.orderId || !params.paymentId) {
      return false;
    }
    return this.verifyHmacHex(
      `${params.orderId}|${params.paymentId}`,
      params.signature,
      this.config.keySecret
    );
  }

  verifyWebhookSignature(payload: string | Buffer, signature: string): boolean {
    return this.verifyHmacHex(payload, signature, this.config.webhookSecret);
  }

  /**
   * Verify webhook signature BEFORE parsing JSON so invalid/forged payloads never trigger JSON.parse errors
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

  mapPaymentStatus(razorpayStatus: string): PaymentStatus {
    switch (razorpayStatus) {
      case 'created':
        return 'CREATED';
      case 'authorized':
        return 'CREATED';
      case 'captured':
        return 'CAPTURED';
      case 'failed':
        return 'FAILED';
      case 'refunded':
        return 'REFUNDED';
      case 'partially_refunded':
        return 'PARTIALLY_REFUNDED';
      default:
        return 'CREATED';
    }
  }

  mapRefundStatus(razorpayStatus: string): RefundStatus {
    switch (razorpayStatus) {
      case 'processed':
        return 'PROCESSED';
      case 'pending':
        return 'PENDING';
      case 'failed':
        return 'FAILED';
      default:
        return 'PENDING';
    }
  }
}

export function createRazorpayAdapter(config: {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}): RazorpayAdapter {
  return new RazorpayAdapter({
    keyId: config.keyId,
    keySecret: config.keySecret,
    webhookSecret: config.webhookSecret,
  });
}