import { randomBytes } from 'crypto';

/**
 * Generate UUID v7 (timestamp + random) for better database index locality than v4.
 */
export function generateId(): string {
  const now = Date.now();
  const timestampBytes = Buffer.alloc(6);
  // Write 48-bit timestamp (6 bytes) - milliseconds since epoch
  const timestamp = BigInt(now);
  timestampBytes.writeUInt32BE(Number(timestamp >> 16n), 0);
  timestampBytes.writeUInt16BE(Number(timestamp & 0xffffn), 4);

  const randomBytes_ = randomBytes(10);
  randomBytes_[0]! = (randomBytes_[0]! & 0x0f) | 0x70; // version 7
  randomBytes_[1]! = (randomBytes_[1]! & 0x3f) | 0x80; // variant 10

  const bytes = Buffer.concat([timestampBytes, randomBytes_]);
  return formatUuid(bytes);
}

export function generateBookingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No I, O, 0, 1
  let code = 'PS-';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function generateQrSecret(): Buffer {
  return randomBytes(32);
}

export function generateSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

function formatUuid(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}