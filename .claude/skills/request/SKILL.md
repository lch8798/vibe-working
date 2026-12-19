---
name: request
description: Writes a request that hands red-zone work (contract values, data structure, payments, permissions, writes to outside accounts, infrastructure) to the owner of that area. Use when the guard stopped a red-zone change, or when someone says "write a request".
---
1. Restate, in plain words, what the person wants to achieve, and check it with them.
2. Find the blocked file's reason (`why`) and owner in zones.yaml: `node tools/kit/zones.mjs explain <file>`.
3. Check first whether something outside the red zone does the job (a filter, a sort, an existing API, the migration generator, a feature switch). Write down why it does not.
4. Write `docs/requests/YYYY-MM-DD-<short-name>.md` with the fields below. Ask the person whether to open it as an issue too (`gh issue create --title "<title>" --body-file <file>`).

| Field | Content |
| --- | --- |
| Title | One line |
| What | One or two sentences, from the user's side |
| Why | The problem and its evidence (a customer's request, a number, a screen) |
| What it needs | Data, API, values to change. The related files you found in the code |
| Why it is red | The reason from zones.yaml, as written |
| Alternatives checked | And why each does not work |
| Done when | Sentences that can be checked: "when X, then Y" |
| How urgent | By when, and what is blocked until then |
