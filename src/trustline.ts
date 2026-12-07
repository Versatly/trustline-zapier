import { createHmac, timingSafeEqual } from 'node:crypto';

export const BASE_URL = (process.env.TRUSTLINE_BASE_URL || 'https://trustline.app').replace(/\/$/, '');
export const API = `${BASE_URL}/api/v1`;

export type Signer = { id: string; email: string; order: number; status: string; turn?: boolean };
export type Document = { id: string; status: string; signers: Signer[]; signedSha256?: string };
export type ListItem = { id: string; status: string; title: string };
export type WebhookEvent = {
  id: string;
  type: string;
  created: string;
  envelope: { id: string; status: string };
  data: Record<string, unknown>;
};
export type ApiError = { error: string; msg?: string; hint?: string; details?: unknown };

export function isTrustlineUrl(url: string): boolean {
  return url === BASE_URL || url.startsWith(`${BASE_URL}/`);
}

export function errorMessage(status: number, body: unknown): string {
  const e = (body ?? {}) as Partial<ApiError>;
  const parts = [e.msg ?? `Trustline answered HTTP ${status}`];
  if (e.hint) parts.push(e.hint);
  return parts.join(' ');
}

export function verifySignature(secret: string, header: string | undefined, body: string, nowSec: number, toleranceSec = 172800): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1 || !/^\d+$/.test(t) || !/^[0-9a-f]{64}$/.test(v1)) return false;
  if (Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(v1, 'hex'));
}

export type CompletedItem = {
  id: string;
  document_id: string;
  title: string | null;
  status: string;
  completed_at: string | null;
  signed_sha256: string | null;
  signers: Signer[];
  event_id: string | null;
  document_url: string;
};

export function completedItem(doc: Document, extra: { title?: string | null; completedAt?: string | null; eventId?: string | null }): CompletedItem {
  return {
    id: doc.id,
    document_id: doc.id,
    title: extra.title ?? null,
    status: doc.status,
    completed_at: extra.completedAt ?? null,
    signed_sha256: doc.signedSha256 ?? null,
    signers: doc.signers,
    event_id: extra.eventId ?? null,
    document_url: `${BASE_URL}/app/e/${doc.id}`,
  };
}
