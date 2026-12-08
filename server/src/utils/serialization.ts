export function jsonBigIntReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return value;
}

export function serializeJsonSafe<T>(value: T): T {
  if (typeof value === 'bigint') {
    return Number(value) as unknown as T;
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date || Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeJsonSafe(item)) as unknown as T;
  }

  const serialized: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    serialized[key] = serializeJsonSafe(entry);
  }

  return serialized as T;
}
