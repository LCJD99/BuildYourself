import { describe, expect, it } from 'vitest';
import { amountInFen, verifiedPaidNotification } from '../lib/alipay-gateway';

const expected = { appId: 'app', sellerId: 'seller', outTradeNo: 'order', totalAmount: '12.30' };
const paid = { notify_id: 'event', trade_no: 'trade', app_id: 'app', seller_id: 'seller', out_trade_no: 'order', total_amount: '12.3', trade_status: 'TRADE_SUCCESS' };

describe('Alipay notification validation', () => {
  it('compares decimal amounts without floating point', () => {
    expect(amountInFen('12.3')).toBe(1230n);
    expect(amountInFen('12.301')).toBeNull();
    expect(amountInFen('-1')).toBeNull();
  });
  it('requires a verified matching payment and rejects refund events', () => {
    expect(verifiedPaidNotification(paid, expected, () => true)).toBe(true);
    expect(verifiedPaidNotification(paid, expected, () => false)).toBe(false);
    expect(verifiedPaidNotification({ ...paid, seller_id: 'other' }, expected, () => true)).toBe(false);
    expect(verifiedPaidNotification({ ...paid, total_amount: '12.31' }, expected, () => true)).toBe(false);
    expect(verifiedPaidNotification({ ...paid, out_biz_no: 'refund' }, expected, () => true)).toBe(false);
    expect(verifiedPaidNotification({ ...paid, trade_status: 'WAIT_BUYER_PAY' }, expected, () => true)).toBe(false);
  });
});
