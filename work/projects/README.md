# Projects

One file per project that needs more than one area: `<id>.yaml`. `node tools/kit/work.mjs board` shows them all, with what is next
and for whom. Close a project by finishing its items, or by deleting the ones you dropped and saying why in the pull request.

```yaml
title: Launch credit top-up
goal: 100 customers top up in the first month (SC-001)
owner: "@mina"                     # keeps it moving and decides when areas disagree
due: 2027-03-02
items:
  - id: rule                       # short, used by "after"
    area: business
    what: Decide the largest top-up
    who: "@mina"
    due: 2027-02-05                # the day it has to be done: the board says what is late
    status: done                   # todo, doing or done: only for items that point at nothing
  - id: flow
    area: development
    what: The top-up flow is live
    who: "@jun"
    flow: topup                    # its state comes from product/flows.yaml
    due: 2027-02-26
    after: [rule]
  - id: post
    area: marketing
    what: Tell customers
    who: "@mina"
    piece: work/marketing/topup-launch.md     # its state comes from the piece
    after: [flow]
```

An item points at one of `piece` (a file in `work/`), `flow` (`product/flows.yaml`) or `change` (an OpenSpec change), and its state
follows from there. "after" lists the items it waits for. Writing a
text and sending it are two items: the first is due before the opening day, the second waits for it. Measuring what came of it can be
due after the project's own day.
