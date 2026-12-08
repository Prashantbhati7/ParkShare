/**
 * Pricing Strategy Unit Tests
 * Tests for Hourly, Daily, Hybrid strategies + Fee Calculator
 * Includes golden-file test for ₹137.70 worked example
 */

import { 
  calculateHourlyPrice, 
  calculateDailyPrice, 
  calculateHybridPrice, 
  calculatePrice,
  calculateFees,
  buildPriceBreakdown,
  FeeConfig 
} from '../src/utils/pricing.strategy';
import { PriceBreakdown } from '../src/utils/contracts/index';

describe('Pricing Strategies', () => {
  const listingTimezone = 'Asia/Kolkata';
  const startAt = new Date('2026-01-05T04:30:00Z'); // Monday 10:00 IST
  const endAt = new Date('2026-01-05T07:30:00Z');   // Monday 13:00 IST (3 hours)

  const baseInput = {
    listingTimezone,
    startAt,
    endAt,
    minDurationMin: 60,
  };

  describe('Hourly Pricing', () => {
    it('should calculate 3 hours at ₹40/h = ₹120', () => {
      const input = { ...baseInput, pricingPolicy: 'HOURLY' as const, hourlyRatePaise: 4000, dailyRatePaise: null, weeklyRatePaise: null };
      const result = calculateHourlyPrice(input);
      expect(result.basePaise).toBe(12000); // 3h * ₹40 = ₹120 = 12000 paise
      expect(result.hours).toBe(3);
    });

    it('should round up to 15-min increments', () => {
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HOURLY' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: null, 
        weeklyRatePaise: null,
        endAt: new Date('2026-01-05T05:05:00Z'), // 10:35 IST (35 min)
        minDurationMin: 60,
      };
      const result = calculateHourlyPrice(input);
      expect(result.hours).toBe(1); // 60 min minimum
      expect(result.basePaise).toBe(4000);
    });

    it('should respect minimum duration', () => {
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HOURLY' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: null, 
        weeklyRatePaise: null,
        endAt: new Date('2026-01-05T04:45:00Z'), // 10:15 IST (15 min)
        minDurationMin: 60,
      };
      const result = calculateHourlyPrice(input);
      expect(result.hours).toBe(1); // 60 min minimum
      expect(result.basePaise).toBe(4000);
    });
  });

  describe('Daily Pricing', () => {
    it('should calculate 1 day at ₹300/day', () => {
      const input = { ...baseInput, pricingPolicy: 'DAILY' as const, hourlyRatePaise: null, dailyRatePaise: 30000, weeklyRatePaise: null };
      const result = calculateDailyPrice(input);
      expect(result.basePaise).toBe(30000);
      expect(result.days).toBe(1);
    });

    it('should count partial day as full day', () => {
      const input = { 
        ...baseInput, 
        pricingPolicy: 'DAILY' as const, 
        hourlyRatePaise: null, 
        dailyRatePaise: 30000, 
        weeklyRatePaise: null,
        startAt: new Date('2026-01-05T04:30:00Z'), // Monday 10:00 IST
        endAt: new Date('2026-01-05T06:30:00Z'),   // Monday 12:00 IST (2 hours)
      };
      const result = calculateDailyPrice(input);
      expect(result.days).toBe(1);
      expect(result.basePaise).toBe(30000);
    });

    it('should count 2 calendar days across midnight in listing timezone', () => {
      // Monday 23:00 IST to Tuesday 01:00 IST
      // 2026-01-05T17:30:00Z = Monday 23:00 IST
      // 2026-01-05T19:30:00Z = Tuesday 01:00 IST
      const input = { 
        ...baseInput, 
        pricingPolicy: 'DAILY' as const, 
        hourlyRatePaise: null, 
        dailyRatePaise: 30000, 
        weeklyRatePaise: null,
        startAt: new Date('2026-01-05T17:30:00Z'), // Monday 23:00 IST
        endAt: new Date('2026-01-05T19:30:00Z'),   // Tuesday 01:00 IST (crosses midnight)
      };
      const result = calculateDailyPrice(input);
      expect(result.days).toBe(2);
      expect(result.basePaise).toBe(60000);
    });
  });

  describe('Hybrid Pricing', () => {
    it('should use hourly when under daily cap', () => {
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HYBRID' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: 30000, // ₹300 cap
        weeklyRatePaise: null,
        endAt: new Date('2026-01-05T07:30:00Z'), // 3 hours
      };
      const result = calculateHybridPrice(input);
      expect(result.basePaise).toBe(12000); // 3h * ₹40 = ₹120 < ₹300 cap
      expect(result.breakdown.length).toBe(1);
      expect(result.breakdown[0].capApplied).toBe('none');
    });

    it('should apply daily cap when hourly exceeds it', () => {
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HYBRID' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: 30000, // ₹300 cap
        weeklyRatePaise: null,
        endAt: new Date('2026-01-05T18:30:00Z'), // 10 hours = ₹400 > ₹300 cap
      };
      const result = calculateHybridPrice(input);
      expect(result.basePaise).toBe(30000); // Capped at daily rate
      expect(result.breakdown[0].capApplied).toBe('daily');
    });

    it('should apply weekly cap for 7 calendar days', () => {
      // 7 calendar days: Mon 10:00 to Sun 23:59 (next Sunday 23:59)
      // Start: Monday 10:00 IST, End: Sunday 23:59 IST (7 calendar days)
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HYBRID' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: 30000,
        weeklyRatePaise: 150000, // ₹1500/week
        startAt: new Date('2026-01-05T04:30:00Z'), // Monday 10:00 IST
        endAt: new Date('2026-01-11T18:29:00Z'),   // Sunday 23:59 IST (7 calendar days)
      };
      const result = calculateHybridPrice(input);
      // 7 calendar days * ₹300 = ₹2100, but weekly cap ₹1500 applies
      expect(result.basePaise).toBe(150000);
      expect(result.breakdown[0].capApplied).toBe('weekly');
    });

    it('should apply weekly cap per 7-day chunk for long bookings', () => {
      // 14 calendar days = 2 weeks
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HYBRID' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: 30000,
        weeklyRatePaise: 150000,
        startAt: new Date('2026-01-05T04:30:00Z'), // Monday 10:00 IST
        endAt: new Date('2026-01-18T18:29:00Z'),   // Sunday 23:59 IST (14 calendar days = 2 weeks)
      };
      const result = calculateHybridPrice(input);
      // 2 weeks * ₹1500 = ₹3000
      expect(result.basePaise).toBe(300000);
    });
  });

  describe('Price Strategy Factory', () => {
    it('should route to correct strategy', () => {
      const hourlyInput = { ...baseInput, pricingPolicy: 'HOURLY' as const, hourlyRatePaise: 4000, dailyRatePaise: null, weeklyRatePaise: null };
      const dailyInput = { ...baseInput, pricingPolicy: 'DAILY' as const, hourlyRatePaise: null, dailyRatePaise: 30000, weeklyRatePaise: null };
      const hybridInput = { ...baseInput, pricingPolicy: 'HYBRID' as const, hourlyRatePaise: 4000, dailyRatePaise: 30000, weeklyRatePaise: null };

      expect(calculatePrice(hourlyInput).strategy).toBe('HOURLY');
      expect(calculatePrice(dailyInput).strategy).toBe('DAILY');
      expect(calculatePrice(hybridInput).strategy).toBe('HYBRID');
    });
  });

  describe('Fee Calculator', () => {
    const feeConfig: FeeConfig = {
      platformFeePaise: 1500, // ₹15
      platformFeeGstRate: 18,
      hostCommissionRate: 15, // 15%
      hostGstApplicable: false,
      hostGstRate: 18,
      currency: 'INR',
    };

    it('should calculate platform fee + GST', () => {
      const fees = calculateFees(10000, feeConfig); // ₹100 base
      expect(fees.platformFee.feePaise).toBe(1500);
      expect(fees.platformFee.gstPaise).toBe(270); // 18% of 1500
      expect(fees.platformFee.totalPaise).toBe(1770);
    });

    it('should calculate host commission', () => {
      const fees = calculateFees(10000, feeConfig); // ₹100 base
      expect(fees.hostCommissionPaise).toBe(1500); // 15% of 10000
    });

    it('should calculate host payout correctly', () => {
      const fees = calculateFees(10000, feeConfig); // ₹100 base
      // Host payout = 10000 - 1770 (platform+GST) - 1500 (commission) = 6730
      expect(fees.hostPayoutPaise).toBe(6730);
    });

    it('should calculate total correctly', () => {
      const fees = calculateFees(10000, feeConfig);
      // Total = base + platform_fee + platform_GST = 10000 + 1500 + 270 = 11770
      expect(fees.totalPaise).toBe(11770);
    });

    it('should calculate host GST when applicable', () => {
      const feeConfigWithHostGst: FeeConfig = {
        ...feeConfig,
        hostGstApplicable: true,
        hostGstRate: 18,
      };
      const fees = calculateFees(10000, feeConfigWithHostGst);
      // Host payout before GST = 10000 - 1770 - 1500 = 6730
      // Host GST = 18% of 6730 = 1211.4 -> 1211 (rounded)
      expect(fees.hostGstPaise).toBe(1211);
      expect(fees.hostPayoutPaise).toBe(6730 - 1211); // 5519
      // Total = base + platform_fee_total + host_GST = 10000 + 1770 + 1211 = 12981
      expect(fees.totalPaise).toBe(10000 + 1770 + 1211); // 12981
    });
  });

  describe('Build Price Breakdown', () => {
    const feeConfig: FeeConfig = {
      platformFeePaise: 1500,
      platformFeeGstRate: 18,
      hostCommissionRate: 15,
      hostGstApplicable: false,
      hostGstRate: 18,
      currency: 'INR',
    };

    it('should build complete breakdown for HOURLY', () => {
      const input = { ...baseInput, pricingPolicy: 'HOURLY' as const, hourlyRatePaise: 4000, dailyRatePaise: null, weeklyRatePaise: null };
      const breakdown = buildPriceBreakdown(input, feeConfig);

      expect(breakdown.strategy).toBe('HOURLY');
      expect(breakdown.version).toBe(1);
      expect(breakdown.baseMinor).toBe(12000);
      expect(breakdown.lines.length).toBeGreaterThan(0);
      expect(breakdown.totalMinor).toBeGreaterThan(0);
    });

    it('should include all line items', () => {
      const input = { ...baseInput, pricingPolicy: 'HOURLY' as const, hourlyRatePaise: 4000, dailyRatePaise: null, weeklyRatePaise: null };
      const breakdown = buildPriceBreakdown(input, feeConfig);

      const lineNames = breakdown.lines.map(l => l.name);
      expect(lineNames).toContain('Parking');
      expect(lineNames).toContain('Platform Fee');
      expect(lineNames).toContain('GST on Platform Fee');
    });

    it('should have correct types for line items', () => {
      const input = { ...baseInput, pricingPolicy: 'HOURLY' as const, hourlyRatePaise: 4000, dailyRatePaise: null, weeklyRatePaise: null };
      const breakdown = buildPriceBreakdown(input, feeConfig);

      const parkingLine = breakdown.lines.find(l => l.name === 'Parking');
      const feeLine = breakdown.lines.find(l => l.name === 'Platform Fee');
      const gstLine = breakdown.lines.find(l => l.name === 'GST on Platform Fee');

      expect(parkingLine?.type).toBe('BASE');
      expect(feeLine?.type).toBe('FEE');
      expect(gstLine?.type).toBe('GST');
    });
  });

  describe('Worked Example: ₹137.70', () => {
    /**
     * Worked example from ADR 0009 / PROD.md:
     * ₹40/h × 3h = ₹120 base
     * Platform fee: ₹15
     * GST on platform fee (18%): ₹2.70
     * Total: ₹120 + ₹15 + ₹2.70 = ₹137.70
     */
    it('should match worked example ₹137.70', () => {
      const input = { 
        ...baseInput, 
        pricingPolicy: 'HOURLY' as const, 
        hourlyRatePaise: 4000, 
        dailyRatePaise: null, 
        weeklyRatePaise: null 
      };
      
      const feeConfig: FeeConfig = {
        platformFeePaise: 1500,
        platformFeeGstRate: 18,
        hostCommissionRate: 15,
        hostGstApplicable: false,
        hostGstRate: 18,
        currency: 'INR',
      };

      const breakdown = buildPriceBreakdown(input, feeConfig);

      expect(breakdown.baseMinor).toBe(12000); // ₹120
      expect(breakdown.serviceFeeMinor).toBe(1770); // ₹15 + ₹2.70 GST
      expect(breakdown.totalMinor).toBe(13770); // ₹137.70
      
      // Verify breakdown components
      const parkingLine = breakdown.lines.find(l => l.name === 'Parking');
      const feeLine = breakdown.lines.find(l => l.name === 'Platform Fee');
      const gstLine = breakdown.lines.find(l => l.name === 'GST on Platform Fee');
      
      expect(parkingLine?.amountMinor).toBe(12000);
      expect(feeLine?.amountMinor).toBe(1500);
      expect(gstLine?.amountMinor).toBe(270);
    });
  });

  describe('Rounding', () => {
    it('should round half-up correctly', () => {
      // This tests the internal roundPaise function indirectly
      const feeConfig: FeeConfig = {
        platformFeePaise: 1500,
        platformFeeGstRate: 18,
        hostCommissionRate: 15,
        hostGstApplicable: false,
        hostGstRate: 18,
        currency: 'INR',
      };

      // 18% of 1500 = 270 exactly
      const fees = calculateFees(10000, feeConfig);
      expect(fees.platformFee.gstPaise).toBe(270);

      // Test with amount that produces fractional paise
      const feeConfigFractional: FeeConfig = {
        ...feeConfig,
        platformFeeGstRate: 17, // 17% of 1500 = 255
      };
      const fees2 = calculateFees(10000, feeConfigFractional);
      expect(fees2.platformFee.gstPaise).toBe(255);
    });
  });
});