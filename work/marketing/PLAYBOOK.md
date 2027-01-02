---
title: Marketing
does: Gets the right people to notice the product and try it
owner: ""
kinds:
  campaign:
    what: "A campaign plan: whom, what to say, where, for how much, and how to tell it worked"
    sections:
      Goal: One number and a date
      Audience: One kind of customer from work/facts/customers.md, and what they do today instead
      Message: One promise, and the claim or rule behind it
      Channels: Where, why there, and what goes up when
      Budget: The amount a person agreed to, and where it goes
      How we will know: The metric, from where, and on which day we look
  ad:
    what: Ad text in versions that test something
    goes_out: true
    sections:
      Where it runs: The place, its length limits, and the page people land on
      Text: The versions, each complete
      What each version tests: The one difference between them
  page:
    what: The words of a landing page, a store listing or a product page
    goes_out: true
    sections:
      One sentence: What it is, for whom, and what changes for them
      Text: In the order people read it
      What the reader does next: One thing
  announcement:
    what: The news that something is new, for customers or the press
    goes_out: true
    sections:
      Who gets it: And why they should care
      Text: The news first, then what it means, then how to start
      Where and when: The channel and the date
---
# Marketing

## Ask for things like
"We launch top-ups in March. Get people to try it." "Write three ads for shop owners." "What should the landing page say?"

## How we do it
1. One campaign, one number. If there is no goal yet, ask which number should move. `product/brief.md` has the success criteria.
2. Write to one kind of customer in their own words. `work/facts/customers.md` has them; support and sales notes have more.
3. One promise per piece, and it must be backed: a rule (`POL-`), a flow, or a claim (`CLM-`). No fact, no sentence. If the
   sentence is worth it, find the evidence and add the claim.
4. Offer angles, not synonyms: a different fear, wish or moment each time. Three good ones beat ten.
5. Check when the thing is really there: `node tools/kit/work.mjs uses <fact>` says whether a rule is only planned or about to change.
6. Every link carries the piece's name (`utm_campaign=<file name>`), so the result can be traced back to it.
7. Set `look_again: <date>` in the header. On that day write what came of it, then one line under "What we learned" here.

## Fresh eyes ask
- As this customer, scrolling fast: what do you think it is, and would you stop?
- Which sentence could a competitor also say? Cut it or make it specific.
- Is anything a promise we do not keep today? Is an offer missing its end date or its conditions?
- Paid or sponsored content: does it say so?

## A person does
Agrees to the budget, publishes, starts and stops spending, answers the press.

## What we learned
