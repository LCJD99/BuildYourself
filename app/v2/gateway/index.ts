import { HttpV2Adapter, type HttpV2AdapterOptions } from './http-adapter';
import type { V2Gateway } from './types';

export * from './errors';
export * from './types';
export { HttpV2Adapter, type HttpV2AdapterOptions } from './http-adapter';
export { MemoryV2Adapter, type MemoryV2Seed } from './memory-adapter';

/** Create the default production v0.2 gateway backed by `/api/v2`. */
export function createHttpV2Gateway(options?: HttpV2AdapterOptions): V2Gateway {
  return new HttpV2Adapter(options);
}
