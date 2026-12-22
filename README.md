# Bawab (بواب)

A phone doorman for Egypt. It answers unknown callers in Egyptian Arabic or English, says it is an automated AI assistant, and writes one ledger row per call. React Native (Expo) for iPhone and Android.

## Run it
    npm install
    npx expo start
    npm test
    npm run typecheck

## Status
Working: ledger, expected deliveries, saved pins, text test calls, call rules.
Not built: phone line, live voice, message sending, contact sync, app integrations, accounts, Arabic interface.

## Layout
- `src/core/agent.ts`: the rules. Pure functions, no network, shared with the future call server.
- `src/core/listen.ts`: offline keyword listener for test calls. A language model will replace it on live calls and return the same `Heard` shape. It never decides to release an address; `agent.ts` does.
- `src/core/script.ts`: every line Bawab says.
- `src/screens`: the four tabs. Plain state tabs for now; move to Expo Router when notifications need deep links.

## Rules that must not change
1. The first sentence says it is an automated AI assistant.
2. Contacts are never answered.
3. A pin is sent only after the right company plus the right order number or cash amount, only to the calling Egyptian mobile, and Bawab never reveals what it expects.
4. No call audio is stored.

## Planned call path
iPhone Focus (Contacts Only) -> operator diverts unanswered calls -> Egyptian number -> call server (`screen`, then voice + model + `step`) -> ledger, SMS or WhatsApp pin, or ring the owner.

Unproven: whether each operator diverts Focus-silenced calls, how fast, and at what cost; and who can supply the +20 number.
