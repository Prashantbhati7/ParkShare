/**
 * Half-open intervals [start, end) in UTC (timestamptz)
 */
export class TimeRange {
  private constructor(
    public readonly start: Date,
    public readonly end: Date
  ) {
    if (!(start < end)) {
      throw new Error('INVALID_RANGE: start must be before end');
    }
  }

  static of(start: Date, end: Date): TimeRange {
    return new TimeRange(new Date(start), new Date(end));
  }

  static fromMinutes(start: Date, durationMinutes: number): TimeRange {
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    return new TimeRange(new Date(start), end);
  }

  get durationMinutes(): number {
    return (this.end.getTime() - this.start.getTime()) / 60_000;
  }

  get durationHours(): number {
    return this.durationMinutes / 60;
  }

  get durationDays(): number {
    return this.durationHours / 24;
  }

  overlaps(other: TimeRange): boolean {
    return this.start < other.end && other.start < this.end;
  }

  contains(other: TimeRange): boolean {
    return this.start <= other.start && other.end <= this.end;
  }

  equals(other: TimeRange): boolean {
    return this.start.getTime() === other.start.getTime() &&
           this.end.getTime() === other.end.getTime();
  }

  isAdjacentTo(other: TimeRange): boolean {
    return this.end.getTime() === other.start.getTime() ||
           other.end.getTime() === this.start.getTime();
  }

  merge(other: TimeRange): TimeRange | null {
    if (!this.overlaps(other) && !this.isAdjacentTo(other)) {
      return null;
    }
    const start = this.start < other.start ? this.start : other.start;
    const end = this.end > other.end ? this.end : other.end;
    return new TimeRange(start, end);
  }

  subtract(other: TimeRange): TimeRange[] {
    if (!this.overlaps(other)) {
      return [this];
    }

    const parts: TimeRange[] = [];
    if (this.start < other.start) {
      parts.push(new TimeRange(this.start, other.start));
    }
    if (other.end < this.end) {
      parts.push(new TimeRange(other.end, this.end));
    }
    return parts;
  }

  intersect(other: TimeRange): TimeRange | null {
    if (!this.overlaps(other)) return null;
    const start = this.start > other.start ? this.start : other.start;
    const end = this.end < other.end ? this.end : other.end;
    return new TimeRange(start, end);
  }

  toString(): string {
    return `[${this.start.toISOString()}, ${this.end.toISOString()})`;
  }

  toJSON(): { start: string; end: string } {
    return {
      start: this.start.toISOString(),
      end: this.end.toISOString()
    };
  }
}

export function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  if (ranges.length <= 1) return [...ranges];

  const sorted = [...ranges].sort((a, b) => a.start.getTime() - b.start.getTime());
  const first = sorted[0];
  if (!first) return [];
  const merged: TimeRange[] = [first];

  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    const current = sorted[i];
    if (!last || !current) continue;
    const mergedRange = last.merge(current);
    if (mergedRange) {
      merged[merged.length - 1] = mergedRange;
    } else {
      merged.push(current);
    }
  }
  return merged;
}

export function subtractRanges(windows: TimeRange[], blocks: TimeRange[]): TimeRange[] {
  let result = [...windows];
  for (const block of blocks) {
    result = result.flatMap(w => w.subtract(block));
  }
  return mergeRanges(result);
}

export function fitsInWindows(range: TimeRange, windows: TimeRange[]): boolean {
  return windows.some(w => w.contains(range));
}

export function splitByCalendarDay(range: TimeRange, timeZone: string): TimeRange[] {
  const parts: TimeRange[] = [];
  let currentStart = new Date(range.start);

  while (currentStart < range.end) {
    const nextMidnight = new Date(currentStart.toLocaleString('en-US', { timeZone }));
    nextMidnight.setHours(24, 0, 0, 0);

    const dayEnd = nextMidnight < range.end ? nextMidnight : range.end;
    parts.push(TimeRange.of(currentStart, dayEnd));
    currentStart = dayEnd;
  }
  return parts;
}

export function startOfDay(date: Date, timezone: string): Date {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = parseInt(parts.find(p => p.type === 'year')?.value || '0');
  const month = parseInt(parts.find(p => p.type === 'month')?.value || '0') - 1;
  const day = parseInt(parts.find(p => p.type === 'day')?.value || '0');
  return new Date(Date.UTC(year, month, day));
}

export function setHours(date: Date, hours: number): Date {
  const result = new Date(date);
  result.setUTCHours(hours, 0, 0, 0);
  return result;
}

export function setMinutes(date: Date, minutes: number): Date {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const result = new Date(date);
  result.setUTCHours(hours, mins, 0, 0);
  return result;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}