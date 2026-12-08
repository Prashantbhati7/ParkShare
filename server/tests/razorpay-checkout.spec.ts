import { createHmac } from 'node:crypto';
import { createRazorpayAdapter } from '../src/services/razorpay.adapter';
import { PaymentsUseCases } from '../src/services/payments.service';
import { FrozenClock } from '../src/utils/clock';

const IDS = {
  booking: '11111111-1111-4111-8111-111111111111',
  renter: '22222222-2222-4222-8222-222222222222',
  listing: '33333333-3333-4333-8333-333333333333',
  space: '44444444-4444-4444-8444-444444444444',
  payment: '55555555-5555-4555-8555-555555555555',
};

describe('Razorpay test checkout order creation & signature verification', () => {
  it('verifies checkout HMAC-SHA256 signatures accurately', () => {
    const adapter = createRazorpayAdapter({
      keyId: 'rzp_test_demoKey123',
      keySecret: 'secret_key_for_test_mode',
      webhookSecret: 'whsec_test',
    });

    const orderId = 'order_RealTest123';
    const paymentId = 'pay_RealTest456';
    const validSig = createHmac('sha256', 'secret_key_for_test_mode')
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      adapter.verifyCheckoutSignature({
        orderId,
        paymentId,
        signature: validSig,
      })
    ).toBe(true);

    expect(
      adapter.verifyCheckoutSignature({
        orderId,
        paymentId,
        signature: 'deadbeef'.repeat(8),
      })
    ).toBe(false);
  });

  it('creates a real Razorpay order when useGateway=true even when ALLOW_DEMO_PAYMENTS=true, and verifies checkout capture', async () => {
    const clock = new FrozenClock(new Date('2026-12-06T10:00:00.000Z'));
    const bookingRow = {
      id: IDS.booking,
      code: 'PS-RZP01',
      renterId: IDS.renter,
      listingId: IDS.listing,
      spaceId: IDS.space,
      totalPaise: BigInt(15000),
      hostPayoutPaise: BigInt(12000),
      priceSnapshot: { basePaise: 15000, platformFeePaise: 1500, gstPaise: 270, totalPaise: 15000 },
      status: 'PENDING_PAYMENT',
      version: 0,
    };

    let savedPayment: any = null;
    const ledgerEntries: any[] = [];

    const prisma: any = {
      $transaction: jest.fn(async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(prisma))),
      booking: {
        findUnique: jest.fn().mockImplementation(async () => ({ ...bookingRow })),
      },
      payment: {
        findFirst: jest.fn().mockImplementation(async () => savedPayment),
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          if (savedPayment && where.providerOrderId === savedPayment.providerOrderId) {
            return { ...savedPayment };
          }
          if (savedPayment && where.id === savedPayment.id) {
            return { ...savedPayment };
          }
          return null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          savedPayment = { ...data, createdAt: clock.now(), updatedAt: clock.now() };
          return { ...savedPayment };
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          savedPayment = { ...savedPayment, ...data };
          return { ...savedPayment };
        }),
      },
      ledgerEntry: {
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          ledgerEntries.push(data);
          return data;
        }),
      },
      outboxEvent: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    const container: any = {
      prisma,
      clock,
      config: {
        NODE_ENV: 'development',
        ALLOW_DEMO_PAYMENTS: true,
        RAZORPAY_KEY_ID: 'rzp_test_demoKey123',
        RAZORPAY_KEY_SECRET: 'secret_key_for_test_mode',
        RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
      },
      logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
      getBookingFacade: () => ({
        confirmBooking: jest.fn().mockImplementation(async () => {
          bookingRow.status = 'CONFIRMED';
          return { ...bookingRow, status: 'CONFIRMED' };
        }),
        getBooking: jest.fn().mockImplementation(async () => ({ ...bookingRow })),
      }),
    };

    const useCases = new PaymentsUseCases(container);
    const mockCreateOrder = jest.fn().mockResolvedValue({
      id: 'order_RzpLiveTest999',
      entity: 'order',
      amount: 15000,
      amount_paid: 0,
      amount_due: 15000,
      currency: 'INR',
      receipt: 'booking_PS-RZP01',
      status: 'created',
      attempts: 0,
      notes: {},
      created_at: 1700000000,
    });
    const mockFetchPayment = jest.fn().mockResolvedValue({
      id: 'pay_RzpLiveTest777',
      order_id: 'order_RzpLiveTest999',
      amount: 15000,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      captured: true,
    });
    (useCases as any).razorpay.createOrder = mockCreateOrder;
    (useCases as any).razorpay.fetchPayment = mockFetchPayment;

    const orderResult = await useCases.createOrder({
      bookingId: IDS.booking,
      userId: IDS.renter,
      useGateway: true,
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(orderResult.orderId).toBe('order_RzpLiveTest999');
    expect(orderResult.keyId).toBe('rzp_test_demoKey123');

    const signature = createHmac('sha256', 'secret_key_for_test_mode')
      .update('order_RzpLiveTest999|pay_RzpLiveTest777')
      .digest('hex');

    const verified = await useCases.verifyCheckoutPayment({
      bookingId: IDS.booking,
      userId: IDS.renter,
      razorpayOrderId: 'order_RzpLiveTest999',
      razorpayPaymentId: 'pay_RzpLiveTest777',
      razorpaySignature: signature,
    });

    expect(verified.outcome).toBe('captured');
    expect(verified.refunded).toBe(false);
    expect(verified.payment.status).toBe('CAPTURED');
    expect(verified.payment.method).toBe('upi');
    expect(bookingRow.status).toBe('CONFIRMED');
    expect(ledgerEntries.length).toBeGreaterThanOrEqual(2);
    expect(ledgerEntries.reduce((sum, e) => sum + Number(e.amountPaise), 0)).toBe(0);
  });

  it('rejects tampered Razorpay checkout signature with UNAUTHENTICATED error', async () => {
    const clock = new FrozenClock(new Date('2026-12-06T10:00:00.000Z'));
    const prisma: any = {
      $transaction: jest.fn(async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(prisma))),
      booking: {
        findUnique: jest.fn().mockResolvedValue({
          id: IDS.booking,
          renterId: IDS.renter,
          status: 'PENDING_PAYMENT',
        }),
      },
      payment: {
        findUnique: jest.fn(),
      },
    };
    const container: any = {
      prisma,
      clock,
      config: {
        NODE_ENV: 'development',
        ALLOW_DEMO_PAYMENTS: true,
        RAZORPAY_KEY_ID: 'rzp_test_demoKey123',
        RAZORPAY_KEY_SECRET: 'secret_key_for_test_mode',
        RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
      },
      logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    };

    const useCases = new PaymentsUseCases(container);
    await expect(
      useCases.verifyCheckoutPayment({
        bookingId: IDS.booking,
        userId: IDS.renter,
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_456',
        razorpaySignature: 'invalid_sig',
      })
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
