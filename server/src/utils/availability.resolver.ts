import { addMinutes } from './timeRange';

export interface TimeRange {
  start: Date;
  end: Date;
}

export interface AvailabilityRule {
  id: string;
  listingId: string;
  weekday: number; // 0=Sunday
  startMin: number; // 0-1439, minutes from midnight in listing timezone
  endMin: number;   // 1-1440
}

export interface AvailabilityException {
  id: string;
  listingId: string;
  kind: 'ADD' | 'BLOCK';
  period: TimeRange;
  reason: string | null;
}

export interface Booking {
  id: string;
  spaceId: string;
  startAt: Date;
  endAt: Date;
  bufferMin: number;
  status: 'PENDING_PAYMENT' | 'CONFIRMED' | 'ACTIVE' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED_BY_RENTER' | 'CANCELLED_BY_HOST';
}

export interface Space {
  id: string;
  listingId: string;
  label: string;
  isActive: boolean;
}

export interface AvailabilityInput {
  listingTimezone: string;
  rules: AvailabilityRule[];
  exceptions: AvailabilityException[];
  bookings: Booking[];
  spaces: Space[];
  queryStart: Date; // UTC
  queryEnd: Date;   // UTC
}

export interface FreeWindow {
  start: Date;
  end: Date;
  freeSpaces: number;
}

function computeSpaceFreeIntervals(input: AvailabilityInput): TimeRange[][] {
  const { listingTimezone, rules, exceptions, bookings, spaces, queryStart, queryEnd } = input;

  const baseIntervals = expandRules(rules, queryStart, queryEnd, listingTimezone);
  const withExceptions = applyExceptions(baseIntervals, exceptions);

  const activeSpaces = spaces.filter((s) => s.isActive);
  if (activeSpaces.length === 0) return [];

  const blockingStatuses = ['PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE', 'COMPLETED'];

  return activeSpaces.map((space) => {
    const spaceBookings = bookings.filter(
      (b) => b.spaceId === space.id && blockingStatuses.includes(b.status)
    );
    const bookedIntervals = spaceBookings.map((b) => ({
      start: b.startAt,
      end: addMinutes(b.endAt, b.bufferMin),
    }));
    return subtractIntervals(withExceptions, bookedIntervals);
  });
}

export function resolveAvailability(input: AvailabilityInput): FreeWindow[] {
  const spaceFreeIntervals = computeSpaceFreeIntervals(input);
  if (spaceFreeIntervals.length === 0) return [];

  return aggregateFreeSpaces(spaceFreeIntervals, input.queryStart, input.queryEnd);
}

export function countContinuouslyFreeSpaces(input: AvailabilityInput): number {
  const { queryStart, queryEnd } = input;
  if (queryEnd <= queryStart) return 0;

  const spaceFreeIntervals = computeSpaceFreeIntervals(input);
  let freeCount = 0;

  for (const intervals of spaceFreeIntervals) {
    const coversWholeRange = intervals.some(
      (interval) => interval.start <= queryStart && interval.end >= queryEnd
    );
    if (coversWholeRange) {
      freeCount++;
    }
  }

  return freeCount;
}

export function getContiguousFreeSpaces(
  windows: FreeWindow[],
  start: Date,
  end: Date
): number {
  const targetStart = start.getTime();
  const targetEnd = end.getTime();
  if (!Number.isFinite(targetStart) || !Number.isFinite(targetEnd) || targetEnd <= targetStart) {
    return 0;
  }

  const sorted = windows
    .filter((w) => w.freeSpaces > 0 && w.end.getTime() > targetStart && w.start.getTime() < targetEnd)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  let cursor = targetStart;
  let minFreeSpaces = Number.POSITIVE_INFINITY;

  for (const w of sorted) {
    const wStart = w.start.getTime();
    const wEnd = w.end.getTime();
    if (wStart > cursor) {
      return 0;
    }
    if (wEnd > cursor) {
      minFreeSpaces = Math.min(minFreeSpaces, w.freeSpaces);
      cursor = Math.max(cursor, wEnd);
      if (cursor >= targetEnd) {
        return Number.isFinite(minFreeSpaces) ? minFreeSpaces : 0;
      }
    }
  }

  return 0;
}

function expandRules(
  rules: AvailabilityRule[],
  queryStart: Date,
  queryEnd: Date,
  listingTimezone: string
): TimeRange[] {
  const intervals: TimeRange[] = [];

  const rulesByWeekday = new Map<number, AvailabilityRule[]>();
  for (const rule of rules) {
    const existing = rulesByWeekday.get(rule.weekday) || [];
    existing.push(rule);
    rulesByWeekday.set(rule.weekday, existing);
  }

  const mergedRules = new Map<number, { start: number; end: number }[]>();
  for (const [weekday, weekdayRules] of rulesByWeekday) {
    mergedRules.set(weekday, mergeIntervals(
      weekdayRules.map(r => ({ start: r.startMin, end: r.endMin }))
    ));
  }

  const startParts = getDatePartsInTimezone(queryStart, listingTimezone);
  let calendarDateUtcMs = Date.UTC(startParts.year, startParts.month, startParts.day);

  while (true) {
    const calDate = new Date(calendarDateUtcMs);
    const year = calDate.getUTCFullYear();
    const month = calDate.getUTCMonth();
    const day = calDate.getUTCDate();
    const dayMidnightUtc = midnightUtcForLocalDate(year, month, day, listingTimezone);

    if (dayMidnightUtc >= queryEnd) {
      break;
    }

    const weekday = calDate.getUTCDay(); // 0=Sunday in listing timezone
    const dayRules = mergedRules.get(weekday) || [];

    for (const rule of dayRules) {
      const ruleStart = minutesToUtc(dayMidnightUtc, rule.start);
      const ruleEnd = minutesToUtc(dayMidnightUtc, rule.end);

      if (ruleStart < queryEnd && ruleEnd > queryStart) {
        intervals.push({
          start: new Date(Math.max(ruleStart.getTime(), queryStart.getTime())),
          end: new Date(Math.min(ruleEnd.getTime(), queryEnd.getTime())),
        });
      }
    }

    calendarDateUtcMs += 24 * 60 * 60 * 1000;
  }

  return intervals;
}

function mergeIntervals(intervals: { start: number; end: number }[]): { start: number; end: number }[] {
  if (intervals.length === 0) return [];

  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const first = sorted[0];
  if (!first) return [];
  const merged: { start: number; end: number }[] = [{ start: first.start, end: first.end }];

  for (const interval of sorted.slice(1)) {
    const last = merged[merged.length - 1];
    if (!last) continue;
    if (interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ start: interval.start, end: interval.end });
    }
  }

  return merged;
}

function applyExceptions(baseIntervals: TimeRange[], exceptions: Array<{ id: string; listingId: string; kind: 'ADD' | 'BLOCK'; period: TimeRange; reason: string | null }>): TimeRange[] {
  let intervals = [...baseIntervals];

  // Apply BLOCKs before ADDs so ADDs can override BLOCKs
  const sortedExceptions = [...exceptions].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'BLOCK' ? -1 : 1;
    return a.period.start.getTime() - b.period.start.getTime();
  });

  for (const exc of sortedExceptions) {
    if (exc.kind === 'BLOCK') {
      intervals = subtractIntervals(intervals, [exc.period]);
    } else {
      intervals = addInterval(intervals, exc.period);
    }
  }

  return mergeTimeRanges(intervals);
}

function addInterval(intervals: TimeRange[], newInterval: TimeRange): TimeRange[] {
  const result: TimeRange[] = [];
  let added = false;

  for (const interval of intervals) {
    if (!added && newInterval.end <= interval.start) {
      result.push(newInterval);
      added = true;
    }
    if (intervalsOverlap(interval, newInterval)) {
      newInterval = {
        start: new Date(Math.min(interval.start.getTime(), newInterval.start.getTime())),
        end: new Date(Math.max(interval.end.getTime(), newInterval.end.getTime())),
      };
    } else {
      result.push(interval);
    }
  }

  if (!added) {
    result.push(newInterval);
  }

  return mergeTimeRanges(result);
}

function subtractIntervals(base: TimeRange[], toSubtract: TimeRange[]): TimeRange[] {
  let result = [...base];

  for (const sub of toSubtract) {
    const next: TimeRange[] = [];
    for (const interval of result) {
      if (!intervalsOverlap(interval, sub)) {
        next.push(interval);
      } else {
        if (interval.start < sub.start) {
          next.push({ start: interval.start, end: new Date(sub.start.getTime()) });
        }
        if (interval.end > sub.end) {
          next.push({ start: new Date(sub.end.getTime()), end: interval.end });
        }
      }
    }
    result = next;
  }

  return mergeTimeRanges(result);
}

function aggregateFreeSpaces(
  spaceFreeIntervals: TimeRange[][],
  queryStart: Date,
  queryEnd: Date
): { start: Date; end: Date; freeSpaces: number }[] {
  const boundaries = new Set<number>();
  boundaries.add(queryStart.getTime());
  boundaries.add(queryEnd.getTime());

  for (const intervals of spaceFreeIntervals) {
    for (const interval of intervals) {
      boundaries.add(interval.start.getTime());
      boundaries.add(interval.end.getTime());
    }
  }

  const sortedBoundaries = [...boundaries].sort((a, b) => a - b);
  const windows: { start: Date; end: Date; freeSpaces: number }[] = [];

  for (let i = 0; i < sortedBoundaries.length - 1; i++) {
    const windowStartTime = sortedBoundaries[i];
    const windowEndTime = sortedBoundaries[i + 1];

    if (windowStartTime === undefined || windowEndTime === undefined) continue;
    if (windowStartTime >= windowEndTime) continue;
    if (windowStartTime >= queryEnd.getTime()) break;
    if (windowEndTime <= queryStart.getTime()) continue;

    const windowStart = new Date(windowStartTime);
    const windowEnd = new Date(windowEndTime);

    const windowMid = new Date(windowStartTime + (windowEndTime - windowStartTime) / 2);
    let freeSpaces = 0;

    for (const intervals of spaceFreeIntervals) {
      for (const interval of intervals) {
        if (interval.start <= windowMid && windowMid < interval.end) {
          freeSpaces++;
          break;
        }
      }
    }

    if (freeSpaces > 0) {
      windows.push({ start: windowStart, end: windowEnd, freeSpaces });
    }
  }

  const merged: { start: Date; end: Date; freeSpaces: number }[] = [];
  for (const window of windows) {
    const last = merged[merged.length - 1];
    if (last && last.end.getTime() === window.start.getTime() && last.freeSpaces === window.freeSpaces) {
      last.end = window.end;
    } else {
      merged.push(window);
    }
  }

  return merged;
}

function intervalsOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.start < b.end && b.start < a.end;
}

function mergeTimeRanges(intervals: TimeRange[]): TimeRange[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const first = sorted[0];
  if (!first) return [];
  const merged: TimeRange[] = [{ start: first.start, end: first.end }];

  for (const interval of sorted.slice(1)) {
    const last = merged[merged.length - 1];
    if (!last) continue;
    if (interval.start <= last.end) {
      last.end = new Date(Math.max(last.end.getTime(), interval.end.getTime()));
    } else {
      merged.push({ start: interval.start, end: interval.end });
    }
  }

  return merged;
}

function getDatePartsInTimezone(
  date: Date,
  timezone: string
): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  return {
    year: parseInt(parts.find((p) => p.type === 'year')?.value || '0', 10),
    month: parseInt(parts.find((p) => p.type === 'month')?.value || '0', 10) - 1,
    day: parseInt(parts.find((p) => p.type === 'day')?.value || '0', 10),
  };
}

function midnightUtcForLocalDate(
  year: number,
  month: number,
  day: number,
  timezone: string
): Date {
  const offsetMinutes = getTimezoneOffsetForDate(year, month, day, timezone);
  const utcMidnight = Date.UTC(year, month, day, 0, 0, 0);
  return new Date(utcMidnight - offsetMinutes * 60000);
}

function getTimezoneOffsetForDate(year: number, month: number, day: number, timezone: string): number {
  // Create a date at noon in the timezone to avoid DST transitions
  const noonDate = new Date(Date.UTC(year, month, day, 12, 0, 0));
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
    timeZoneName: 'longOffset',
  });
  const formatted = formatter.format(noonDate);
  // Parse the offset from the formatted string (e.g., "GMT+5:30" -> 330, "GMT-03:30" -> -210)
  const match = formatted.match(/GMT([+-]\d+):?(\d*)/);
  if (match && match[1] !== undefined) {
    const sign = match[1].startsWith('-') ? -1 : 1;
    const hours = Math.abs(parseInt(match[1], 10));
    const mins = parseInt(match[2] || '0', 10);
    return sign * (hours * 60 + mins);
  }
  return 0;
}

function minutesToUtc(midnightInTz: Date, minutes: number): Date {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return new Date(midnightInTz.getTime() + hours * 60 * 60 * 1000 + mins * 60 * 1000);
}