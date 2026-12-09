import { describe, expect, it } from 'vitest';
import { validPaymentOrigin } from '../lib/payment-origin';

describe('payment origin', () => {
  it('allows production HTTP only for an explicitly enabled loopback origin', () => {
    expect(validPaymentOrigin('http://127.0.0.1:3000', 'http://127.0.0.1:3000', 'production', true)).toBe(true);
    expect(validPaymentOrigin('http://127.0.0.1:3000', 'http://127.0.0.1:3000', 'production', false)).toBe(false);
    expect(validPaymentOrigin('http://example.com', 'http://example.com', 'production', true)).toBe(false);
    expect(validPaymentOrigin('http://localhost.example.com', 'http://localhost.example.com', 'production', true)).toBe(false);
    expect(validPaymentOrigin('http://localhost:3000', 'http://evil.example', 'production', true)).toBe(false);
  });
});
