# Requests

What one area asks of another, and red-zone work handed to its owner. The `/request` skill writes one file per request here:
`YYYY-MM-DD-<short-name>.md`. Open ones are on the board of the area that is asked (`node tools/kit/work.mjs board`).

```markdown
---
title: A banner for the top-up launch
from: marketing
to: design                 # the area that can do it (work/<area>/). Red-zone work goes to development
who: "@jun"                # optional: a person in that area
by: 2027-02-24
status: open               # open, doing, done or declined
answer: ""                 # when done or declined: where the result is, or why not
---

## What
One or two sentences, from the side of the person who needs it

## Why
The problem and its evidence: a customer's words, a number, a screen

## Done when
Sentences someone can check: "when X, then Y"

## What you need to know
Files, facts (POL-..., CLM-...), sizes, examples. What you already tried or ruled out, and why
```

Does somebody have to say yes first? A line in the text puts that on their board:
`- [ ] @mina: says yes to 21,400 won of credits, by 2027-02-20`.

For red-zone work, "What you need to know" also has the reason from `zones.yaml` as written, and the data, API or values to change.
