import zapier, { defineApp } from 'zapier-platform-core';
import packageJson from '../package.json' with { type: 'json' };
import authentication from './authentication.js';
import sendDocument from './creates/send_document.js';
import { afters, befores } from './middleware.js';
import findDocument from './searches/find_document.js';
import documentCompleted from './triggers/document_completed.js';

export default defineApp({
  version: packageJson.version,
  platformVersion: zapier.version,
  authentication,
  beforeRequest: [...befores],
  afterResponse: [...afters],
  triggers: { [documentCompleted.key]: documentCompleted },
  creates: { [sendDocument.key]: sendDocument },
  searches: { [findDocument.key]: findDocument },
  searchOrCreates: {},
});
