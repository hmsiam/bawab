# Bawab call server

Runs whole calls: decides who is answered, follows the rules in `../src/core`, and writes the ledger. It works on text. Speech in and out belongs to the phone line side, which is not built.

    npm install
    npm run simulate     # plays six calls locally and prints the ledger
    npm test
    npm start            # needs the secrets in .env.example, set in the environment

Needs Node 22.13 or later.

## Phone line side (`Authorization: Bearer GATEWAY_TOKEN`)
| Request | Body | Meaning |
|---|---|---|
| `POST /v1/gateway/calls` | `callId`, `from`, `divertedBy?` | A call arrived. `answer: false` means let it ring out. |
| `POST /v1/gateway/calls/:id/turns` | `turn` (1, 2, 3...), `text` | The caller said something. Speak `say`, then do `then`: `listen`, `hang_up` or `ring_owner`. |
| `POST /v1/gateway/calls/:id/end` | | The caller hung up. |

Retries are safe. If `divertedBy` is missing and `from` is a user's own number, the caller is treated as hidden, which is what a Vodafone Egypt test showed.

## App side (`Authorization: Bearer` the user's token)
`GET /v1/me`, `DELETE /v1/me`, `PUT /v1/me/settings`, `PUT /v1/me/contacts`, `GET /v1/me/ledger`, `PATCH` and `DELETE /v1/me/ledger/:id`.

Users are created with `POST /v1/admin/users` and `ADMIN_TOKEN`. The reply holds the access key to type into the app's Setup screen, shown once. There is no check yet that a person owns the number, so do not open it to the public.

## Understanding callers
With `ANTHROPIC_API_KEY` set, a Claude model labels each sentence and writes the one-line summary. It is sent the caller's words and Bawab's previous line, never the orders or addresses. It cannot release an address: `agent.ts` decides. After 2.5 seconds or any failure, keywords take over. Without a key, keywords do everything. The default model requires 30-day data retention by the provider, which belongs in the privacy policy.

## Safety
- Ten wrong order numbers in a day stop anyone proving an order for that user until it cools down.
- Contacts are stored as keyed hashes. Callers' words are erased when the call is filed; the ledger keeps the summary, or the caller's last two sentences when no model is used.
- With `MESSENGER=none`, a pin cannot be sent, so the owner is rung.

## Before real calls
1. A phone line and speech.
2. A message provider for pins.
3. When Bawab rings the owner, the company number must be a saved contact that the Focus allows. Otherwise the ring is silenced and diverted back; the server refuses that bounce for 60 seconds.
4. Phone number verification, backups, HTTPS in front, rate limits, and one server process only (SQLite, in-memory queues).
