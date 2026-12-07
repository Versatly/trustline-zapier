import { type Bundle, defineTrigger, type ZObject } from 'zapier-platform-core';
import fixtures from '../test/fixtures/trustline-api.json' with { type: 'json' };
import { API, completedItem, type Document, type ListItem, verifySignature, type WebhookEvent } from '../trustline.js';

type Subscription = { id: string; secret?: string };
type Downloads = { pdf?: string; cert?: string };

async function enrich(z: ZObject, documentId: string, extra: { completedAt?: string | null; eventId?: string | null; title?: string | null }) {
  const doc = (await z.request({ url: `${API}/envelopes/${encodeURIComponent(documentId)}` })).data as Document;
  let title = extra.title ?? null;
  if (title === null) {
    const list = (await z.request({ url: `${API}/envelopes`, params: { status: 'completed', limit: '50' } })).data as ListItem[];
    title = list.find((d) => d.id === documentId)?.title ?? null;
  }
  const links = (await z.request({ url: `${API}/envelopes/${encodeURIComponent(documentId)}/download` })).data as Downloads;
  return { ...completedItem(doc, { ...extra, title }), signed_pdf_url: links.pdf ?? null, certificate_url: links.cert ?? null };
}

const performSubscribe = async (z: ZObject, bundle: Bundle): Promise<Subscription> => {
  const res = await z.request({
    url: `${API}/webhooks`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { url: bundle.targetUrl, events: ['envelope.completed'] },
  });
  return res.data as Subscription;
};

const performUnsubscribe = async (z: ZObject, bundle: Bundle) => {
  const id = (bundle.subscribeData as Subscription | undefined)?.id;
  if (!id) return {};
  const res = await z.request({ url: `${API}/webhooks/${encodeURIComponent(id)}`, method: 'DELETE', skipThrowForStatus: true });
  if (res.status !== 404) res.throwForStatus();
  return res.data ?? {};
};

const perform = async (z: ZObject, bundle: Bundle) => {
  const secret = (bundle.subscribeData as Subscription | undefined)?.secret;
  const raw = bundle.rawRequest;
  if (secret && raw?.content !== undefined) {
    const header = Object.entries(raw.headers ?? {}).find(([k]) => k.toLowerCase().replace(/^http-/, '') === 'trustline-signature')?.[1];
    if (!verifySignature(secret, header, raw.content, Math.floor(Date.now() / 1000))) {
      throw new z.errors.HaltedError('Ignored a webhook delivery whose Trustline signature did not verify.');
    }
  }
  const event = bundle.cleanedRequest as WebhookEvent;
  if (event.type !== 'envelope.completed') return [];
  return [await enrich(z, event.envelope.id, { completedAt: event.created, eventId: event.id })];
};

const performList = async (z: ZObject, _bundle: Bundle) => {
  const list = (await z.request({ url: `${API}/envelopes`, params: { status: 'completed', limit: '3' } })).data as ListItem[];
  return Promise.all(list.map((d) => enrich(z, d.id, { title: d.title })));
};

export default defineTrigger({
  key: 'document_completed',
  noun: 'Document',
  display: {
    label: 'Document Completed',
    description: 'Triggers when every signer has signed a document and the signed PDF and audit certificate are ready.',
  },
  operation: {
    type: 'hook',
    performSubscribe,
    performUnsubscribe,
    perform,
    performList,
    sample: {
      ...completedItem(fixtures.status_completed, {
        title: 'Integration test agreement',
        completedAt: '2026-12-07T20:53:18.693Z',
        eventId: 'env_jghpayz217jpf9xg.7',
      }),
      document_url: 'https://trustline.app/app/e/env_jghpayz217jpf9xg',
      signed_pdf_url: fixtures.download_completed.pdf,
      certificate_url: fixtures.download_completed.cert,
    },
    outputFields: [
      { key: 'id', label: 'Document ID' },
      { key: 'title', label: 'Title' },
      { key: 'status', label: 'Status' },
      { key: 'completed_at', label: 'Completed At', type: 'datetime' },
      { key: 'signed_sha256', label: 'Signed PDF SHA-256' },
      { key: 'signed_pdf_url', label: 'Signed PDF URL (valid 1 hour)' },
      { key: 'certificate_url', label: 'Audit Certificate URL (valid 1 hour)' },
      { key: 'document_url', label: 'Document URL' },
      { key: 'signers[]email', label: 'Signer Email' },
      { key: 'signers[]status', label: 'Signer Status' },
    ],
  },
});
