---
name: request
description: Asks another area for something, or hands red-zone work (contract values, data structure, payments, permissions, writes to outside accounts, infrastructure) to its owner, in writing. Use when the guard stopped a red-zone change, when another area has to do or decide something ("ask design for a banner", "can legal look at this"), or when someone says "write a request".
---
1. Restate, in plain words, what the person wants to achieve, and check it with them.
2. Who can do it: an area (`node tools/kit/work.mjs areas`), or the owner of a red file (`node tools/kit/zones.mjs explain <file>`, area `development`).
   If the person's own area can do it, do it there (the work skill, or the build skill) and write no request.
3. For a red file, check first whether something outside the red zone does the job (a filter, a sort, an existing API, the migration
   generator, a feature switch). Write down why it does not.
4. Write `docs/requests/YYYY-MM-DD-<short-name>.md` in the form of `docs/requests/README.md`. Say everything the other side needs to start
   without asking back. Then `node tools/kit/work.mjs check`. In a public repository the whole internet reads it, and an issue too: only a
   request about the code (`to: development`) goes in, without customers, plans or numbers. The person says everything else themselves.
5. It is on the other side's board once it is merged. If it cannot wait for that, the person tells them now. Ask whether they should get a
   mail as well, through an issue:
   `gh issue create --title "<title>" --body-file <file> --assignee <login>` (in the browser:
   `gh api repos/<owner>/<repo>/issues -f title="<title>" -F body=@<file> -f "assignees[]=<login>"`).
   In a project, add it as an item (`work/projects/`).

Answering one: do it or decline it, then set `status` and `answer` in the header. The answer says where the result is, or why not
and what would work instead.
