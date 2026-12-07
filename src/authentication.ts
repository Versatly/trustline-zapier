import type { Authentication, Bundle, ZObject } from 'zapier-platform-core';
import { API } from './trustline.js';

export type Account = { plan: string | null; status: string | null; canSend: boolean };

const test = async (z: ZObject, _bundle: Bundle): Promise<Account> => {
  const res = await z.request({ url: `${API}/account` });
  return res.data as Account;
};

export default {
  type: 'custom',
  fields: [
    {
      key: 'apiKey',
      label: 'API Key',
      type: 'password',
      required: true,
      helpText: 'Create an API key in Trustline under [Agents and API keys](https://trustline.app/app/agents). Keys start with `tlk_`.',
    },
  ],
  test,
  connectionLabel: 'Trustline ({{plan}} plan)',
} satisfies Authentication;
