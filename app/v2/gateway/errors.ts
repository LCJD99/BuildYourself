/** Normalized error categories exposed across the V2Gateway seam. */
export type GatewayErrorKind =
  | 'conflict'
  | 'validation'
  | 'not_found'
  | 'agent_unavailable'
  | 'bad_request'
  | 'network';

/**
 * Structured error thrown by all V2Gateway adapters so callers never inspect
 * raw HTTP status codes or transport-specific payloads.
 */
export class GatewayError extends Error {
  readonly kind: GatewayErrorKind;
  readonly status: number | null;
  readonly issues: string[];

  constructor(
    kind: GatewayErrorKind,
    message: string,
    options: { status?: number | null; issues?: string[] } = {},
  ) {
    super(message);
    this.name = 'GatewayError';
    this.kind = kind;
    this.status = options.status ?? null;
    this.issues = options.issues ?? [];
  }
}

/** Type guard for GatewayError instances. */
export function isGatewayError(value: unknown): value is GatewayError {
  return value instanceof GatewayError;
}

/** Map an HTTP status code and optional `{ error, issues }` body into a GatewayError. */
export function gatewayErrorFromHttp(
  status: number,
  payload: { error?: unknown; issues?: unknown } | null,
  fallbackMessage = '请求失败，请稍后重试。',
): GatewayError {
  const message = typeof payload?.error === 'string' && payload.error.trim()
    ? payload.error.trim()
    : fallbackMessage;
  const issues = Array.isArray(payload?.issues)
    ? payload.issues.filter((item): item is string => typeof item === 'string')
    : [];

  let kind: GatewayErrorKind = 'bad_request';
  if (status === 409) kind = 'conflict';
  else if (status === 422) kind = 'validation';
  else if (status === 404) kind = 'not_found';
  else if (status === 502 || status === 503 || status === 504) kind = 'agent_unavailable';

  return new GatewayError(kind, message, { status, issues });
}
