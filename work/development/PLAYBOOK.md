---
title: Development
does: Builds the software and fixes it
owner: ""
kinds: {}              # its pieces are specs, code and tests, not files in this folder
---
# Development

## Ask for things like
"Customers should be able to pay by bank transfer." "The export is slow." "Change the button to say 'Start free'."

Anyone can ask. You do not need to know how it is built, only what should be different for the person using it.

## How we do it
1. `/build` takes a change from a sentence to a checked pull request: it writes what will change, waits for your OK where
   it matters, builds it, tests it, and tells you what to click to see it.
2. Say who needs it, what they should be able to do, and what should happen when it goes wrong. An example beats a rule.
3. Words inside the app or on the website are code too. They are quick changes, but `/build` makes them.
4. Something broken: write the bug first (`work/qa/`, kind `bug`), so the fix can prove it is gone.
5. Money, stored data, permissions and production are red (`docs/zones.md`): the owner says yes first. If you are not the
   owner, `/request` hands it over with everything they need.
6. When a rule changes, other areas are still saying the old one. `node tools/kit/work.mjs uses POL-...` lists every text
   that relies on it, and how the rule came to be: read that before you propose another value. The check fails until each
   text is read again. That belongs to the same change.

## Fresh eyes ask
The reviewer of every pull request does this: `.claude/agents/reviewer.md`.

## A person does
Says yes to red changes, merges, and looks at the result.

## What we learned
Decisions about how it is built go to `docs/adr/`.
