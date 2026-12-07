import { createHmac } from 'node:crypto';
import nock from 'nock';
import { afterEach, describe, expect, it } from 'vitest';
import zapier from 'zapier-platform-core';
import { buildBody } from '../creates/send_document.js';
import App from '../index.js';
import { verifySignature } from '../trustline.js';
import fx from './fixtures/trustline-api.json' with { type: 'json' };

const appTester = zapier.createAppTester(App);
const BASE = 'https://trustline.app';
const authData = { apiKey: 'tlk_unit_test_key' };
const DOC = fx.create.id;

afterEach(() => {
  expect(nock.pendingMocks()).toEqual([]);
  nock.cleanAll();
});

describe('authentication', () => {
  it('tests the key against GET /api/v1/account with a Bearer header', async () => {
    nock(BASE, { reqheaders: { authorization: 'Bearer tlk_unit_test_key' } })
      .get('/api/v1/account')
      .reply(200, fx.account);
    const out = await appTester(App.authentication!.test as never, { authData } as never);
    expect(out).toMatchObject({ plan: 'team', canSend: true });
  });

  it('turns a 401 into a readable auth error', async () => {
    nock(BASE).get('/api/v1/account').reply(401, fx.unauthorized);
    await expect(appTester(App.authentication!.test as never, { authData } as never)).rejects.toThrow(/missing or invalid API key/);
  });

  it('never sends the API key to a non-Trustline host (PDF downloads)', async () => {
    nock('https://files.example.com', { badheaders: ['authorization'] })
      .get('/a.pdf')
      .reply(200, Buffer.from('%PDF-1.4 test'));
    nock(BASE, { reqheaders: { authorization: 'Bearer tlk_unit_test_key' } })
      .post('/api/v1/envelopes', (b) => b.pdf === Buffer.from('%PDF-1.4 test').toString('base64') && b.text === undefined)
      .reply(201, fx.create);
    const out = await appTester(
      App.creates.send_document.operation.perform as never,
      {
        authData,
        inputData: { title: 'T', pdf: 'https://files.example.com/a.pdf', signers: [{ name: 'Ada', email: 'ada@example.com' }] },
      } as never,
    );
    expect(out).toMatchObject({ id: DOC, status: 'sent' });
  });
});

describe('send document', () => {
  it('posts text documents with send:true by default', async () => {
    nock(BASE)
      .post('/api/v1/envelopes', {
        title: 'Integration test agreement',
        signers: [{ name: 'Ada Signer', email: 'ada@integrations.example' }],
        text: 'Hello',
        send: true,
      })
      .reply(201, fx.create);
    const out = await appTester(
      App.creates.send_document.operation.perform as never,
      {
        authData,
        inputData: { title: 'Integration test agreement', text: 'Hello', signers: [{ name: 'Ada Signer', email: 'ada@integrations.example' }] },
      } as never,
    );
    expect(out).toMatchObject({ id: DOC, title: 'Integration test agreement', document_url: `${BASE}/app/e/${DOC}` });
  });

  it('surfaces the API validation message', async () => {
    nock(BASE).post('/api/v1/envelopes').reply(400, fx.bad_request);
    await expect(
      appTester(
        App.creates.send_document.operation.perform as never,
        {
          authData,
          inputData: { title: 'x', text: 'y', signers: [{ name: 'A', email: 'a@example.com' }] },
        } as never,
      ),
    ).rejects.toThrow(/signers: Invalid input/);
  });

  it('validates input before calling the API', () => {
    expect(() => buildBody({ title: 't', signers: [{ name: 'a', email: 'a@example.com' }] })).toThrow(/either Document Text or a PDF/);
    expect(() => buildBody({ title: 't', text: 'x', signers: [] })).toThrow(/at least one signer/);
    expect(() => buildBody({ title: 't', text: 'x', pdf: 'u', signers: [{ name: 'a', email: 'b' }] }, 'AAAA')).toThrow(/not both/);
    expect(buildBody({ title: 't', text: 'x', send: 'false', expiresInDays: '7', signers: [{ name: 'a', email: 'b', order: '2' }] })).toEqual({
      title: 't',
      text: 'x',
      send: false,
      expiresInDays: 7,
      signers: [{ name: 'a', email: 'b', order: 2 }],
    });
  });
});

describe('get document status', () => {
  it('returns the document', async () => {
    nock(BASE).get(`/api/v1/envelopes/${DOC}`).reply(200, fx.status_completed);
    const out = (await appTester(App.searches.find_document.operation.perform as never, { authData, inputData: { id: DOC } } as never)) as unknown[];
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: DOC, status: 'completed' });
  });

  it('returns no result for an unknown id', async () => {
    nock(BASE).get('/api/v1/envelopes/env_doesnotexist').reply(404, fx.not_found);
    const out = await appTester(App.searches.find_document.operation.perform as never, { authData, inputData: { id: 'env_doesnotexist' } } as never);
    expect(out).toEqual([]);
  });
});

describe('document completed trigger', () => {
  const trigger = App.triggers.document_completed.operation as unknown as Record<string, (...a: unknown[]) => unknown>;
  const enrichMocks = () => {
    nock(BASE).get(`/api/v1/envelopes/${DOC}`).reply(200, fx.status_completed);
    nock(BASE).get('/api/v1/envelopes').query({ status: 'completed', limit: '50' }).reply(200, fx.list_completed);
    nock(BASE).get(`/api/v1/envelopes/${DOC}/download`).reply(200, fx.download_completed);
  };

  it('subscribes a REST hook for envelope.completed and unsubscribes it', async () => {
    nock(BASE)
      .post('/api/v1/webhooks', { url: 'https://hooks.zapier.com/abc', events: ['envelope.completed'] })
      .reply(201, fx.hook_add);
    const sub = await appTester(trigger.performSubscribe as never, { authData, targetUrl: 'https://hooks.zapier.com/abc' } as never);
    expect(sub).toEqual(fx.hook_add);
    nock(BASE).delete(`/api/v1/webhooks/${fx.hook_add.id}`).reply(200, { ok: true });
    await appTester(trigger.performUnsubscribe as never, { authData, subscribeData: sub } as never);
  });

  it('accepts a correctly signed delivery captured from the real API', async () => {
    enrichMocks();
    const d = fx.delivery_completed;
    const t = Number(/t=(\d+)/.exec(d.headers['trustline-signature'])![1]);
    const realNow = Date.now;
    Date.now = () => t * 1000;
    try {
      const out = (await appTester(
        trigger.perform as never,
        {
          authData,
          subscribeData: fx.hook_add,
          cleanedRequest: JSON.parse(d.body),
          rawRequest: { headers: { 'Http-Trustline-Signature': d.headers['trustline-signature'] }, content: d.body },
        } as never,
      )) as Record<string, unknown>[];
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({
        id: DOC,
        title: 'Integration test agreement',
        status: 'completed',
        completed_at: '2026-12-07T20:53:18.693Z',
        event_id: `${DOC}.7`,
        signed_pdf_url: fx.download_completed.pdf,
      });
    } finally {
      Date.now = realNow;
    }
  });

  it('rejects a delivery with a forged signature', async () => {
    const d = fx.delivery_completed;
    await expect(
      appTester(
        trigger.perform as never,
        {
          authData,
          subscribeData: fx.hook_add,
          cleanedRequest: JSON.parse(d.body),
          rawRequest: { headers: { 'Http-Trustline-Signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}` }, content: d.body },
        } as never,
      ),
    ).rejects.toThrow(/did not verify/);
  });

  it('polls completed documents for sample data (performList)', async () => {
    nock(BASE).get('/api/v1/envelopes').query({ status: 'completed', limit: '3' }).reply(200, fx.list_completed);
    nock(BASE).get(`/api/v1/envelopes/${DOC}`).reply(200, fx.status_completed);
    nock(BASE).get(`/api/v1/envelopes/${DOC}/download`).reply(200, fx.download_completed);
    const out = (await appTester(trigger.performList as never, { authData } as never)) as Record<string, unknown>[];
    expect(out[0]).toMatchObject({ id: DOC, title: 'Integration test agreement', status: 'completed' });
  });
});

describe('verifySignature', () => {
  it('matches the HMAC scheme documented at /docs (hex HMAC-SHA256 of t.body)', () => {
    const body = '{"a":1}';
    const v1 = createHmac('sha256', 'whsec_x').update(`100.${body}`).digest('hex');
    expect(verifySignature('whsec_x', `t=100,v1=${v1}`, body, 100)).toBe(true);
    expect(verifySignature('whsec_y', `t=100,v1=${v1}`, body, 100)).toBe(false);
    expect(verifySignature('whsec_x', `t=100,v1=${v1}`, body, 100 + 172801)).toBe(false);
    expect(verifySignature('whsec_x', undefined, body, 100)).toBe(false);
  });
});
