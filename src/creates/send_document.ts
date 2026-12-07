import { type Bundle, defineCreate, type ZObject } from 'zapier-platform-core';
import fixtures from '../test/fixtures/trustline-api.json' with { type: 'json' };
import { API, BASE_URL, type Document } from '../trustline.js';

type SignerInput = { name?: string; email?: string; order?: number | string };
type Input = {
  title: string;
  text?: string;
  pdf?: string;
  signers?: SignerInput[];
  message?: string;
  send?: boolean | string;
  expiresInDays?: number | string;
};

export function buildBody(input: Input, pdfBase64?: string): Record<string, unknown> {
  const signers = (input.signers ?? [])
    .filter((s) => s.name || s.email)
    .map((s) => {
      if (!s.name || !s.email) throw new Error('Each signer needs a name and an email.');
      const order = s.order === undefined || s.order === '' ? undefined : Number(s.order);
      return order ? { name: s.name, email: s.email, order } : { name: s.name, email: s.email };
    });
  if (signers.length === 0) throw new Error('Add at least one signer.');
  const hasText = Boolean(input.text?.trim());
  if (hasText === Boolean(pdfBase64)) throw new Error('Provide either Document Text or a PDF File, not both.');
  const body: Record<string, unknown> = { title: input.title, signers };
  if (hasText) body.text = input.text;
  if (pdfBase64) body.pdf = pdfBase64;
  if (input.message) body.message = input.message;
  if (input.expiresInDays !== undefined && input.expiresInDays !== '') body.expiresInDays = Number(input.expiresInDays);
  body.send = !(input.send === false || input.send === 'false');
  return body;
}

const perform = async (z: ZObject, bundle: Bundle<Input>) => {
  let pdf: string | undefined;
  if (bundle.inputData.pdf) {
    const file = await z.request({ url: bundle.inputData.pdf, raw: true });
    pdf = Buffer.from(await file.buffer()).toString('base64');
  }
  const res = await z.request({
    url: `${API}/envelopes`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: buildBody(bundle.inputData, pdf),
  });
  const doc = res.data as Document;
  return { ...doc, title: bundle.inputData.title, document_url: `${BASE_URL}/app/e/${doc.id}` };
};

export default defineCreate({
  key: 'send_document',
  noun: 'Document',
  display: {
    label: 'Send Document for Signature',
    description: 'Creates a document from text or a PDF and emails each signer a signing link.',
  },
  operation: {
    inputFields: [
      { key: 'title', label: 'Title', required: true, helpText: 'Shown to signers and in the audit certificate.' },
      {
        key: 'text',
        label: 'Document Text',
        type: 'text',
        required: false,
        helpText: 'Plain text. Trustline turns it into a PDF with a signature and date line per signer. Use this or PDF File.',
      },
      { key: 'pdf', label: 'PDF File', type: 'file', required: false, helpText: 'A PDF up to 20 MB. Use this or Document Text.' },
      {
        key: 'signers',
        label: 'Signers',
        required: true,
        children: [
          { key: 'name', label: 'Signer Name', required: true },
          { key: 'email', label: 'Signer Email', required: true },
          { key: 'order', label: 'Signing Order', type: 'integer', required: false, helpText: '1 signs first. Leave blank to invite everyone at once.' },
        ],
      },
      { key: 'message', label: 'Message to Signers', type: 'text', required: false },
      { key: 'expiresInDays', label: 'Expires In (Days)', type: 'integer', required: false, helpText: '1 to 365.' },
      {
        key: 'send',
        label: 'Send Now',
        type: 'boolean',
        default: 'true',
        required: false,
        helpText: 'Yes emails the signers now. No saves a draft you can review in Trustline.',
      },
    ],
    perform,
    sample: { ...fixtures.create, title: 'Integration test agreement', document_url: 'https://trustline.app/app/e/env_jghpayz217jpf9xg' },
    outputFields: [
      { key: 'id', label: 'Document ID' },
      { key: 'status', label: 'Status' },
      { key: 'title', label: 'Title' },
      { key: 'document_url', label: 'Document URL' },
      { key: 'signers[]id', label: 'Signer ID' },
      { key: 'signers[]email', label: 'Signer Email' },
      { key: 'signers[]status', label: 'Signer Status' },
    ],
  },
});
