# Bawab (بواب)

A phone doorman for Egypt. It answers unknown callers in Egyptian Arabic or English, says it is an automated AI assistant, and writes one ledger row per call. React Native (Expo) for iPhone and Android.

## Run it
    npm install
    npx expo start
    npm test
    npm run typecheck

## Status
Working: ledger, expected deliveries, saved pins, text test calls, call rules.
The app connects to the server from Setup, works offline and sends changes later (`src/core/sync.ts`). Not yet run on a real phone.
Working with simulated calls: the call server in `server/`, see its README.
Not built: phone line, live voice, message sending, app integrations, sign-up, Arabic interface.

## Layout
- `src/core/agent.ts`: the rules. Pure functions, no network, shared with the future call server.
- `src/core/listen.ts`: offline keyword listener for test calls. A language model will replace it on live calls and return the same `Heard` shape. It never decides to release an address; `agent.ts` does.
- `src/core/script.ts`: every line Bawab says.
- `src/screens`: the four tabs. Plain state tabs for now; move to Expo Router when notifications need deep links.

## Rules that must not change
1. The first sentence says it is an automated AI assistant.
2. Contacts are never answered when the network shows their number. When it is hidden they cannot be recognised.
3. A pin is sent only after the right company plus the right order number or cash amount, only to the calling Egyptian mobile or, when that is hidden, a mobile the proven caller gave and confirmed, and Bawab never reveals what it expects.
4. No call audio is stored.

## Planned call path
iPhone Focus (Contacts Only) -> operator diverts unanswered calls -> Egyptian number -> call server (`screen`, then voice + model + `step`) -> ledger, SMS or WhatsApp pin, or ring the owner.

Tested by hand on one Vodafone Egypt iPhone: a Focus-silenced call was diverted, but the receiving phone showed the diverting number, not the caller's. So Bawab asks for a number when it is hidden.

Unproven: whether a SIP trunk carries the original caller's number, other operators, divert delay and cost, and who can supply the +20 number.
