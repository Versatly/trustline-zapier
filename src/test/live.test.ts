import { execSync } from 'node:child_process';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import zapier from 'zapier-platform-core';
import App from '../index.js';
import { API, BASE_URL, verifySignature } from '../trustline.js';

const KEY = process.env.TRUSTLINE_API_KEY;
const appTester = zapier.createAppTester(App);
const authData = { apiKey: KEY ?? '' };
const trigger = App.triggers.document_completed.operation as unknown as Record<string, (...a: unknown[]) => unknown>;

type Delivery = { headers: IncomingHttpHeaders; body: string };
const deliveries: Delivery[] = [];
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    deliveries.push({ headers: req.headers, body });
    res.writeHead(200).end('{}');
  });
});
let hookUrl = process.env.TRUSTLINE_TEST_HOOK_URL ?? '';

async function waitFor(pred: (d: Delivery) => boolean, ms = 90_000): Promise<Delivery> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = deliveries.find(pred);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('no matching webhook delivery');
}

describe.skipIf(!KEY)(`live against ${BASE_URL}`, () => {
  let sub: { id: string; secret: string };
  let docId = '';
  const signer = process.env.TRUSTLINE_TEST_SIGNER_EMAIL ?? `zapier-live-${Date.now()}@integrations.example`;

  beforeAll(async () => {
    if (!hookUrl) {
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      hookUrl = `http://localhost:${(server.address() as AddressInfo).port}/zapier`;
    }
  });
  afterAll(() => server.close());

  it('auth test returns the account', async () => {
    const out = (await appTester(App.authentication!.test as never, { authData } as never)) as { canSend: boolean };
    expect(typeof out.canSend).toBe('boolean');
  });

  it('a wrong key fails the auth test', async () => {
    await expect(appTester(App.authentication!.test as never, { authData: { apiKey: 'tlk_wrong' } } as never)).rejects.toThrow(/invalid API key/);
  });

  it('subscribes the REST hook and receives a signed test delivery', async () => {
    sub = (await appTester(trigger.performSubscribe as never, { authData, targetUrl: hookUrl } as never)) as typeof sub;
    expect(sub.id).toMatch(/^whk_/);
    const ping = await fetch(`${API}/webhooks/${sub.id}/test`, { method: 'POST', headers: { Authorization: `Bearer ${KEY}` } });
    expect(ping.status).toBe(200);
    if (hookUrl.includes('localhost')) {
      const d = await waitFor((x) => x.body.includes('"ping"'));
      expect(verifySignature(sub.secret, String(d.headers['trustline-signature']), d.body, Math.floor(Date.now() / 1000))).toBe(true);
    }
  });

  it('sends a document for signature', async () => {
    const out = (await appTester(
      App.creates.send_document.operation.perform as never,
      {
        authData,
        inputData: {
          title: 'Zapier live test',
          text: 'This document tests the Trustline Zapier integration.',
          signers: [{ name: 'Live Signer', email: signer }],
        },
      } as never,
    )) as { id: string; status: string };
    expect(out.id).toMatch(/^env_/);
    expect(out.status).toBe('sent');
    docId = out.id;
  });

  it('gets the document status', async () => {
    const out = (await appTester(App.searches.find_document.operation.perform as never, { authData, inputData: { id: docId } } as never)) as {
      status: string;
      signers: { email: string }[];
    }[];
    expect(out[0]?.status).toBe('sent');
    expect(out[0]?.signers[0]?.email).toBe(signer);
  });

  it.skipIf(!process.env.TRUSTLINE_E2E_SIGN_CMD)('fires Document Completed from the real webhook after the signer signs', { timeout: 240_000 }, async () => {
    execSync(process.env.TRUSTLINE_E2E_SIGN_CMD!, { env: { ...process.env, SIGN_EMAIL: signer, SIGN_NAME: 'Live Signer' }, stdio: 'ignore' });
    const d = await waitFor((x) => x.body.includes('envelope.completed') && x.body.includes(docId), 120_000);
    const out = (await appTester(
      trigger.perform as never,
      {
        authData,
        subscribeData: sub,
        cleanedRequest: JSON.parse(d.body),
        rawRequest: { headers: { 'Http-Trustline-Signature': String(d.headers['trustline-signature']) }, content: d.body },
      } as never,
    )) as Record<string, unknown>[];
    expect(out[0]).toMatchObject({ id: docId, status: 'completed', title: 'Zapier live test' });
    expect(String(out[0]?.signed_pdf_url)).toContain('/signed');
    const list = (await appTester(trigger.performList as never, { authData } as never)) as { id: string }[];
    expect(list.map((x) => x.id)).toContain(docId);
  });

  it('unsubscribes the REST hook', async () => {
    await appTester(trigger.performUnsubscribe as never, { authData, subscribeData: sub } as never);
    const hooks = (await (await fetch(`${API}/webhooks`, { headers: { Authorization: `Bearer ${KEY}` } })).json()) as { id: string }[];
    expect(hooks.map((h) => h.id)).not.toContain(sub.id);
  });
});
