import { PriceBreakdown, CancellationPolicy } from './contracts/index';

export interface PricingInput {
  listingTimezone: string;
  pricingPolicy: 'HOURLY' | 'DAILY' | 'HYBRID';
  hourlyRatePaise: number | null;
  dailyRatePaise: number | null;
  weeklyRatePaise: number | null;
  startAt: Date;
  endAt: Date;
  minDurationMin: number;
}

export interface FeeConfig {
  platformFeePaise: number;
  platformFeeGstRate: number; // e.g., 18 for 18%
  hostCommissionRate: number; // e.g., 15 for 15%
  hostGstApplicable: boolean;
  hostGstRate: number; // e.g., 18 for 18%
  currency: string;
}

export function roundPaise(amount: number): number {
  return Math.round(amount);
}

export function calculatePlatformFee(feeConfig: FeeConfig): { feePaise: number; gstPaise: number; totalPaise: number } {
  const feePaise = feeConfig.platformFeePaise;
  const gstPaise = roundPaise(feePaise * feeConfig.platformFeeGstRate / 100);
  return {
    feePaise,
    gstPaise,
    totalPaise: feePaise + gstPaise,
  };
}

export function calculateHostCommission(subtotalPaise: number, commissionRate: number): number {
  return roundPaise(subtotalPaise * commissionRate / 100);
}

export function calculateHostGst(hostPayoutPaise: number, gstRate: number): number {
  return roundPaise(hostPayoutPaise * gstRate / 100);
}

export function calculateHourlyPrice(input: PricingInput): { basePaise: number; hours: number } {
  const durationMs = input.endAt.getTime() - input.startAt.getTime();
  const durationMin = durationMs / 60000;
  
  const billedMin = Math.max(input.minDurationMin, Math.ceil(durationMin / 15) * 15);
  const hours = billedMin / 60;
  
  const rate = input.hourlyRatePaise ?? 0;
  const basePaise = roundPaise(hours * rate);
  
  return { basePaise, hours };
}

/**
 * Calendar days in listing timezone, partial day = full day
 */
export function calculateDailyPrice(input: PricingInput): { basePaise: number; days: number } {
  const start = new Date(input.startAt);
  const end = new Date(input.endAt);
  
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: input.listingTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  
  const startDateStr = formatter.format(start);
  const endDateStr = formatter.format(end);
  
  // Parse as UTC dates to avoid timezone issues
  const [startYear = 1970, startMonth = 1, startDay = 1] = startDateStr.split('-').map(Number);
  const [endYear = 1970, endMonth = 1, endDay = 1] = endDateStr.split('-').map(Number);
  
  // Calendar days = end_day - start_day + 1 (inclusive of both start and end dates)
  const startOrdinal = Date.UTC(startYear, startMonth - 1, startDay) / 86400000;
  const endOrdinal = Date.UTC(endYear, endMonth - 1, endDay) / 86400000;
  const days = Math.max(1, endOrdinal - startOrdinal + 1);
  
  const rate = input.dailyRatePaise ?? 0;
  const basePaise = days * rate;
  
  return { basePaise, days };
}

/**
 * ADR 0010: Hybrid = min(hourlySum, dailyCap per calendar day, weeklyCap per 7-day chunk)
 */
export function calculateHybridPrice(input: PricingInput): { basePaise: number; breakdown: HybridBreakdown[] } {
  const { startAt, endAt, listingTimezone, hourlyRatePaise, dailyRatePaise, weeklyRatePaise, minDurationMin } = input;
  
  if (!hourlyRatePaise) {
    throw new Error('Hourly rate required for hybrid pricing');
  }
  
  const days = splitByCalendarDay(startAt, endAt, listingTimezone);
  const breakdown: HybridBreakdown[] = [];
  
  for (const day of days) {
    const dayStart = day.start;
    const dayEnd = day.end;
    
    const durationMin = (dayEnd.getTime() - dayStart.getTime()) / 60000;
    const billedMin = Math.max(minDurationMin, Math.ceil(durationMin / 15) * 15);
    const hours = billedMin / 60;
    const hourlySum = roundPaise(hours * hourlyRatePaise);
    
    let dayPrice = hourlySum;
    let capApplied: 'none' | 'daily' | 'weekly' = 'none';
    
    if (dailyRatePaise !== null && dailyRatePaise < hourlySum) {
      dayPrice = dailyRatePaise;
      capApplied = 'daily';
    }
    
    breakdown.push({
      date: new Intl.DateTimeFormat('en-CA', { timeZone: listingTimezone }).format(dayStart),
      dayStart,
      dayEnd,
      durationMin: Math.round(durationMin),
      hourlySum,
      dailyCap: dailyRatePaise,
      dayPrice,
      capApplied,
    });
  }
  
  let subtotal = breakdown.reduce((sum, d) => sum + d.dayPrice, 0);
  
  const totalDays = breakdown.length;
  if (weeklyRatePaise !== null && totalDays >= 7) {
    const chunks = chunkArray(breakdown, 7);
    let weeklyTotal = 0;
    
    for (const chunk of chunks) {
      const chunkSum = chunk.reduce((sum, d) => sum + d.dayPrice, 0);
      weeklyTotal += Math.min(chunkSum, weeklyRatePaise);
    }
    
    if (weeklyTotal < subtotal) {
      subtotal = weeklyTotal;
      for (const d of breakdown) {
        if (d.capApplied === 'daily') d.capApplied = 'weekly';
        else if (d.capApplied === 'none') d.capApplied = 'weekly';
      }
    }
  }
  
  return { basePaise: subtotal, breakdown };
}

export interface HybridBreakdown {
  date: string;
  dayStart: Date;
  dayEnd: Date;
  durationMin: number;
  hourlySum: number;
  dailyCap: number | null;
  dayPrice: number;
  capApplied: 'none' | 'daily' | 'weekly';
}

function splitByCalendarDay(start: Date, end: Date, timezone: string): { start: Date; end: Date }[] {
  const parts: { start: Date; end: Date }[] = [];
  let current = new Date(start);
  
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone });
  
  while (current < end) {
    const dateStr = formatter.format(current);
    const nextMidnight = new Date(dateStr + 'T00:00:00');
    nextMidnight.setDate(nextMidnight.getDate() + 1);
    
    const dayEnd = nextMidnight < end ? nextMidnight : end;
    parts.push({ start: new Date(current), end: dayEnd });
    current = dayEnd;
  }
  
  return parts;
}

function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

export function calculatePrice(input: PricingInput): { basePaise: number; strategy: string; version: number; details: any } {
  switch (input.pricingPolicy) {
    case 'HOURLY': {
      const { basePaise, hours } = calculateHourlyPrice(input);
      return { basePaise, strategy: 'HOURLY', version: 1, details: { hours } };
    }
    case 'DAILY': {
      const { basePaise, days } = calculateDailyPrice(input);
      return { basePaise, strategy: 'DAILY', version: 1, details: { days } };
    }
    case 'HYBRID': {
      const { basePaise, breakdown } = calculateHybridPrice(input);
      return { basePaise, strategy: 'HYBRID', version: 2, details: { breakdown } };
    }
    default:
      throw new Error(`Unknown pricing policy: ${input.pricingPolicy}`);
  }
}

export function calculateFees(
  basePaise: number,
  feeConfig: FeeConfig
): { platformFee: { feePaise: number; gstPaise: number; totalPaise: number }; hostCommissionPaise: number; hostGstPaise: number; totalPaise: number; hostPayoutPaise: number } {
  const platformFee = calculatePlatformFee(feeConfig);
  const hostCommissionPaise = calculateHostCommission(basePaise, feeConfig.hostCommissionRate);
  
  const hostPayoutBeforeGst = basePaise - platformFee.totalPaise - hostCommissionPaise;
  const hostGstPaise = feeConfig.hostGstApplicable ? calculateHostGst(hostPayoutBeforeGst, feeConfig.hostGstRate) : 0;
  const hostPayoutPaise = hostPayoutBeforeGst - hostGstPaise;
  
  const totalPaise = basePaise + platformFee.totalPaise + hostGstPaise;
  
  return {
    platformFee,
    hostCommissionPaise,
    hostGstPaise,
    totalPaise,
    hostPayoutPaise,
  };
}

export function buildPriceBreakdown(
  input: PricingInput,
  feeConfig: FeeConfig
): PriceBreakdown {
  const { basePaise, strategy, version, details } = calculatePrice(input);
  const fees = calculateFees(basePaise, feeConfig);
  
  const lines = [
    { name: 'Parking', amountMinor: basePaise, type: 'BASE' as const },
    { name: 'Platform Fee', amountMinor: fees.platformFee.feePaise, type: 'FEE' as const },
    { name: 'GST on Platform Fee', amountMinor: fees.platformFee.gstPaise, type: 'GST' as const },
  ];
  
  if (fees.hostCommissionPaise > 0) {
    lines.push({ name: 'Host Commission', amountMinor: -fees.hostCommissionPaise, type: 'FEE' as const });
  }
  
  if (fees.hostGstPaise > 0) {
    lines.push({ name: 'Host GST', amountMinor: fees.hostGstPaise, type: 'GST' as const });
  }
  
  const taxBreakdown = [
    { name: 'GST', rate: `${feeConfig.platformFeeGstRate}%`, amount_paise: fees.platformFee.gstPaise, on: 'platform_fee' },
  ];
  
  if (feeConfig.hostGstApplicable) {
    taxBreakdown.push({
      name: 'GST',
      rate: `${feeConfig.hostGstRate}%`,
      amount_paise: fees.hostGstPaise,
      on: 'host_payout'
    });
  }
  
  return {
    baseMinor: basePaise,
    serviceFeeMinor: fees.platformFee.totalPaise,
    gstMinor: fees.platformFee.gstPaise + fees.hostGstPaise,
    discountMinor: 0,
    totalMinor: fees.totalPaise,
    lines,
    strategy,
    version,
  };
}