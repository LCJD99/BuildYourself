import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { AlipaySdk } from 'alipay-sdk';

/** Low-level gateway only: callers must persist orders and enforce authorization. */
export type PaymentConfig = {
  appId: string;
  privateKey: string;
  alipayPublicKey: string;
  sellerId: string;
  gateway: string;
};

type SandboxFile = {
  appIds?: Array<{ appId?: string; appPrivatePkcsKey?: string; alipayPublicKey?: string }>;
};

export function loadPaymentConfig(): PaymentConfig {
  const sellerId = process.env.ALIPAY_SELLER_ID?.trim() ?? '';
  const mode = process.env.ALIPAY_MODE;
  if (mode === 'sandbox') {
    const path = process.env.ALIPAY_SANDBOX_CONFIG;
    if (!path || !isAbsolute(path)) throw new Error('ALIPAY_SANDBOX_CONFIG must be an absolute path');
    const data = JSON.parse(readFileSync(path, 'utf8')) as SandboxFile;
    const app = data.appIds?.[0];
    if (!app?.appId || !app.appPrivatePkcsKey || !app.alipayPublicKey) throw new Error('Invalid sandbox configuration');
    return { appId: app.appId, privateKey: app.appPrivatePkcsKey, alipayPublicKey: app.alipayPublicKey, sellerId, gateway: 'https://openapi-sandbox.dl.alipaydev.com/gateway.do' };
  }
  if (mode === 'production') {
    if (!sellerId) throw new Error('ALIPAY_SELLER_ID is required');
    const { ALIPAY_APP_ID: appId, ALIPAY_PRIVATE_KEY: privateKey, ALIPAY_PUBLIC_KEY: alipayPublicKey } = process.env;
    if (!appId || !privateKey || !alipayPublicKey) throw new Error('Production payment credentials are incomplete');
    return { appId, privateKey, alipayPublicKey, sellerId, gateway: 'https://openapi.alipay.com/gateway.do' };
  }
  throw new Error('ALIPAY_MODE must be sandbox or production');
}

export function amountInFen(value: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

export function verifiedPaidNotification(
  params: Record<string, string>,
  expected: { appId: string; sellerId: string; outTradeNo: string; totalAmount: string },
  verify: (params: Record<string, string>) => boolean,
): boolean {
  const expectedAmount = amountInFen(expected.totalAmount);
  const receivedAmount = amountInFen(params.total_amount ?? '');
  return verify(params) && !!params.notify_id && !!params.trade_no && params.app_id === expected.appId &&
    params.seller_id === expected.sellerId && params.out_trade_no === expected.outTradeNo &&
    expectedAmount !== null && receivedAmount === expectedAmount &&
    (params.trade_status === 'TRADE_SUCCESS' || params.trade_status === 'TRADE_FINISHED') &&
    !params.out_biz_no && !params.gmt_refund && !params.refund_fee;
}

export class AlipayGateway {
  private readonly sdk: AlipaySdk;
  readonly config: PaymentConfig;
  constructor(config: PaymentConfig) {
    this.config = config;
    this.sdk = new AlipaySdk({ appId: config.appId, privateKey: config.privateKey, alipayPublicKey: config.alipayPublicKey, gateway: config.gateway, signType: 'RSA2', keyType: 'PKCS1', camelcase: false });
  }

  pagePay(order: { outTradeNo: string; totalAmount: string; subject: string }, returnUrl: string, notifyUrl?: string): string {
    const amount = amountInFen(order.totalAmount);
    if (amount === null || amount < 1n || amount > 10000000000n) throw new Error('Invalid order amount');
    return this.sdk.pageExec('alipay.trade.page.pay', 'POST', {
      returnUrl,
      ...(notifyUrl ? { notifyUrl } : {}),
      bizContent: { out_trade_no: order.outTradeNo, total_amount: order.totalAmount, subject: order.subject, product_code: 'FAST_INSTANT_TRADE_PAY' },
    });
  }

  query(outTradeNo: string) {
    return this.sdk.exec('alipay.trade.query', { bizContent: { out_trade_no: outTradeNo } }, { validateSign: true });
  }

  close(outTradeNo: string) {
    return this.sdk.exec('alipay.trade.close', { bizContent: { out_trade_no: outTradeNo } }, { validateSign: true });
  }

  refund(outTradeNo: string, refundAmount: string, outRequestNo: string) {
    return this.sdk.exec('alipay.trade.refund', { bizContent: { out_trade_no: outTradeNo, refund_amount: refundAmount, out_request_no: outRequestNo } }, { validateSign: true });
  }

  queryRefund(outTradeNo: string, outRequestNo: string) {
    return this.sdk.exec('alipay.trade.fastpay.refund.query', { bizContent: { out_trade_no: outTradeNo, out_request_no: outRequestNo } }, { validateSign: true });
  }

  checkNotification(params: Record<string, string>, order: { outTradeNo: string; totalAmount: string }): boolean {
    return verifiedPaidNotification(params, { ...order, appId: this.config.appId, sellerId: this.config.sellerId }, value => this.sdk.checkNotifySignV2(value));
  }

  matchesNotification(params: Record<string, string>, order: { outTradeNo: string; totalAmount: string }): boolean {
    const amount = amountInFen(params.total_amount ?? '');
    return !!this.config.sellerId && !!params.notify_id && !!params.trade_no && params.app_id === this.config.appId &&
      params.seller_id === this.config.sellerId && params.out_trade_no === order.outTradeNo &&
      amount !== null && amount === amountInFen(order.totalAmount) && this.sdk.checkNotifySignV2(params);
  }
}
