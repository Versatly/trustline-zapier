import { type Bundle, defineSearch, type ZObject } from 'zapier-platform-core';
import fixtures from '../test/fixtures/trustline-api.json' with { type: 'json' };
import { API, BASE_URL, type Document } from '../trustline.js';

const perform = async (z: ZObject, bundle: Bundle<{ id: string }>) => {
  const res = await z.request({
    url: `${API}/envelopes/${encodeURIComponent(bundle.inputData.id.trim())}`,
    skipThrowForStatus: true,
  });
  if (res.status === 404) return [];
  res.throwForStatus();
  const doc = res.data as Document;
  return [{ ...doc, document_url: `${BASE_URL}/app/e/${doc.id}` }];
};

export default defineSearch({
  key: 'find_document',
  noun: 'Document',
  display: {
    label: 'Get Document Status',
    description: 'Finds a document by ID and returns its status and each signer’s status.',
  },
  operation: {
    inputFields: [{ key: 'id', label: 'Document ID', required: true, helpText: 'Starts with `env_`.' }],
    perform,
    sample: { ...fixtures.status_completed, document_url: 'https://trustline.app/app/e/env_jghpayz217jpf9xg' },
    outputFields: [
      { key: 'id', label: 'Document ID' },
      { key: 'status', label: 'Status' },
      { key: 'signedSha256', label: 'Signed PDF SHA-256' },
      { key: 'document_url', label: 'Document URL' },
      { key: 'signers[]email', label: 'Signer Email' },
      { key: 'signers[]status', label: 'Signer Status' },
    ],
  },
});
