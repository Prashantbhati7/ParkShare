export interface Clock {
  now(): Date;
  nowMs(): number;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  nowMs(): number {
    return Date.now();
  }
}

export class FrozenClock implements Clock {
  private frozenTime: Date;

  constructor(initialTime?: Date) {
    this.frozenTime = initialTime || new Date();
  }

  now(): Date {
    return new Date(this.frozenTime.getTime());
  }

  nowMs(): number {
    return this.frozenTime.getTime();
  }

  advance(ms: number): void {
    this.frozenTime = new Date(this.frozenTime.getTime() + ms);
  }

  setTime(time: Date): void {
    this.frozenTime = new Date(time.getTime());
  }
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}