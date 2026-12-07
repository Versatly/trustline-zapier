# Trustline for Zapier

The official [Trustline](https://trustline.app) integration for Zapier, built on the Zapier Platform CLI (zapier-platform-core 19, TypeScript).

Trustline sends documents for e-signature. Create a document from text or a PDF, and Trustline emails each signer a signing link, in a set order if you want one. When everyone has signed you get a tamper-evident signed PDF with a separate audit certificate and a hash-chained audit trail. Trustline is built to meet ESIGN Act and UETA requirements.

Plans: Solo $9/month (1 sender), Team $19/month (5 senders), Operator $49/month (25 senders). Every plan starts with a 14-day trial (card required). Pricing: https://trustline.app/pricing

## What it does

| Kind | Key | What happens |
| --- | --- | --- |
| Trigger (REST hook) | `document_completed` | Subscribes a Trustline webhook for `envelope.completed` (`POST /api/v1/webhooks`), removes it when the Zap is turned off (`DELETE /api/v1/webhooks/{id}`), verifies the `trustline-signature` HMAC on every delivery, and returns the document, its title, signers, signed PDF hash and 1-hour download links for the signed PDF and audit certificate. Sample data comes from `GET /api/v1/envelopes?status=completed`. |
| Action | `send_document` | Creates a document from text or a PDF file and emails each signer (`POST /api/v1/envelopes` with `send: true`). Set Send Now to No to save a draft. |
| Search | `find_document` | Gets a document's status and each signer's status by ID (`GET /api/v1/envelopes/{id}`). |

Authentication is a Trustline API key (`tlk_...`), created by a person in Trustline under Agents and API keys (https://trustline.app/app/agents), sent as `Authorization: Bearer`. The key is only ever sent to trustline.app, never to the host a PDF is downloaded from. The connection test calls `GET /api/v1/account`.

Sending needs an active plan or trial. Without one the API answers 402 `plan_required`, and the Zap shows Trustline's message with the checkout link.

API reference: https://trustline.app/docs/api. The API paths say `envelopes`; each one is a document.

## Develop

```sh
npm ci
npm run check        # typecheck + biome + unit tests (recorded real API responses, ~2 s)
npm run validate     # zapier-platform validate
TRUSTLINE_API_KEY=tlk_... npm run test:live   # against https://trustline.app (or TRUSTLINE_BASE_URL)
```

The unit tests replay responses recorded from the Trustline API (`src/test/fixtures/trustline-api.json`), including a real `envelope.completed` delivery re-signed with a fixture secret.

The live suite runs the auth test, subscribes the REST hook and checks a signed test delivery, sends a document, reads its status, and unsubscribes. When `TRUSTLINE_E2E_SIGN_CMD` is set to a command that signs the invite sent to `$SIGN_EMAIL`, it also waits for the real `envelope.completed` webhook and runs the trigger on it. Against production, set `TRUSTLINE_TEST_HOOK_URL` to a public https endpoint you control and `TRUSTLINE_TEST_SIGNER_EMAIL` to an inbox you own.

## Publish

```sh
npx zapier-platform login
npx zapier-platform register "Trustline"   # once, creates the integration
npx zapier-platform push
npx zapier-platform promote 1.0.0          # after testing in a private Zap
```

Support: pedro@trustline.app. Licence: MIT, Versatly Holdings, LLC.
