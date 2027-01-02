---
title: QA
does: Finds what breaks before customers do
owner: ""
kinds:
  plan:
    what: What to try before a release, and what counts as passing
    sections:
      Scope: The flows and rules this covers, by id
      What could go wrong: Worst first, by what it costs a customer or us
      Checks: A table of steps, the expected result, and whether a test or a person does it
      Not tested: And why that is acceptable
  bug:
    what: Something that does not do what the spec says
    dated: true
    sections:
      What happens: Exactly, with the message on the screen
      What should happen: With the rule or scenario that says so
      How to see it: Numbered steps, the kind of account, device and browser
      Whom it hurts: How many, since when, and whether money or data is involved
      Cause and fix: Filled in by whoever fixes it, with the test that now catches it
  release:
    what: Go or no-go for a release
    dated: true
    sections:
      What changes: For the people using it
      What was checked: The command or steps, and what came out
      Known problems: And why we can live with each
      Way back: How to undo it, and how long that takes
      Decision: Go or no-go, and who said so
---
# QA

## Ask for things like
"Try to break the new sign-up." "A customer was charged twice." "Can we release on Friday?"

## How we do it
1. Automatic tests come first: every scenario of a flow and every `POL-` rule already has one, and the trace check says which
   is missing. QA looks for what no scenario mentions.
2. Use the app that runs in your workspace, or a preview, with made-up people and the payment provider's test mode. Never production. First
   as a person would, and then as an unlucky one: nothing entered, far too much, pressed twice, the back
   button, two tabs, a slow connection, no permission, a phone, a very long name.
3. Say which of the checks you ran, and what you saw. "Not checked" is a fine answer. "Should work" is not.
4. Reproduce a bug before you write it down, twice if you can, also there and not in production. If you cannot, write what you tried.
5. Order bugs by harm: money or data lost, then someone cannot finish, then annoying. Lost money or data: tell the owner now,
   and open an incident in `work/operations/`.
6. A confirmed bug becomes a failing test, then `/build` fixes it. If customers noticed, `work/support/` gets an answer for them.

## Fresh eyes ask
- Could someone else follow the steps and see the same thing?
- Which check would still pass if the feature were broken?

## A person does
Says go or no-go.

## What we learned
