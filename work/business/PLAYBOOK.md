---
title: Business
does: Works out where the money comes from, and whether it adds up
owner: ""
kinds:
  case:
    what: "Whether something is worth the money: a price, a plan, a deal, a hire"
    sections:
      Question: The decision, and by when
      Who pays and why: And what they pay for today instead
      Numbers: Low, expected and high, each marked measured, estimated or assumed
      What has to be true: The assumptions that decide it, and the cheapest way to test each
      Recommendation: One, with the reason
      Decision: What was decided, by whom
  report:
    what: A weekly or monthly report
    dated: true
    sections:
      In three sentences: What someone with one minute needs to know
      Numbers: Each metric by id, this period, the last one, and the target
      What changed and why: What we know, and what we only suspect
      Needs a decision: The question, the options, your recommendation
      Next: What happens until the next report
  market:
    what: A look at a competitor, a market or prices
    dated: true
    sections:
      Question: What we want to know, and what we would do differently
      What we found: Each point with a link and the day you looked
      What it means for us: And what it does not
      Not found: What you looked for in vain
  partnership:
    what: A proposal to a partner
    goes_out: true
    sections:
      What they get: In their terms
      What we get: And what it costs us
      Proposal: The text they read
      Next step: One, small, with a date
  update:
    what: A letter to investors or the board
    dated: true
    goes_out: true
    sections:
      In three sentences: How it is going, honestly
      Numbers: The same metrics as last time, by id, also the ones that got worse
      What we learned: And what we change because of it
      Where you can help: One or two requests they can act on
  goals:
    what: Goals for a quarter or a year
    sections:
      What matters most: One paragraph. What we stop doing belongs here too
      Goals: At most three, each with a number, the metric id and an owner
      How we check: When, and what happens if we are behind
---
# Business

## Ask for things like
"Should we offer a yearly plan?" "Write this month's report." "What do the others charge?" "Would this partner make sense?"

## How we do it
1. Name the decision first. A case nobody will decide on is not worth writing.
2. Numbers about us use the definitions in `work/facts/metrics.yaml`. If a word has no definition yet, write one before the number.
3. Mark every number: measured (where), estimated (how) or assumed. The answer is a range, and one or two assumptions decide it: say which.
4. Put calculations in a CSV next to the piece, or in a spreadsheet with visible formulas, and work the result out twice by different ways.
5. Look at competitors only through what they publish. Write the link and the day: prices change.
6. A report says what needs a decision. If nothing does, say that, and keep it short. Asked for before the month is over: say until
   which day the numbers count, and compare no part of a month with a whole one.
7. A changed price or plan is a contract value and a rule (red): once decided, `/request` or `/build` carries it into the product, and
   the check finds every text that still has the old one.

## Fresh eyes ask
- If the most uncertain number were half as large, would the recommendation change? Does the text say so?
- What would someone who disagrees say first?

## A person does
Decides, negotiates, signs, sets prices.

## What we learned
