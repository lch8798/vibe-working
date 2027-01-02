---
title: Operations
does: Keeps the service running, and people informed
owner: ""
kinds:
  incident:
    what: "What broke, for whom, and what keeps it from happening again. Dated with the day it broke: --date 2027-03-07"
    dated: true
    sections:
      Impact: Who could not do what, from when to when, how many
      Timeline: Time and event, from the first sign to the end
      Cause: What happened, not who did it
      What we did: What ended it
      So it does not happen again: The action, who, by when
  notice:
    what: A message to customers about an outage, maintenance or a change
    dated: true
    goes_out: true
    sections:
      Who gets it: Which customers, and how it reaches them
      Text: One per channel, a mail with its subject. What happened, what it means for them, what to do, when they hear more
      When: The time, with the time zone
  routine:
    what: A job that comes back, written so that anyone can do it. The board reminds its owner
    needs: [every]       # day, week, month, quarter, year, "2 weeks", or request. Then makes: business/report, or last: <the day it was done>
    sections:
      When: How often, and what starts it
      Steps: Numbered, with what you should see after each
      How to tell it worked: The number or the screen to look at
      When it goes wrong: What to do, and whom to ask
---
# Operations

## Ask for things like
"The site is down." "Tell customers about Sunday's maintenance." "Write down how we do the monthly invoices."

## How we do it
1. Production is touched only through the actions in `ops/actions.yaml`, with `/ops`. If no action fits, ask for one with
   `/request`. Never improvise in production.
2. Something is broken: first make it work again (often `/ops rollback`), then tell customers, then look for the cause.
3. A first notice goes out within the hour, even if all it says is what we know and when the next one comes. No guesses
   about the cause, no blame, and no promise about a time you do not control. A credit or a refund is promised after whoever decides
   about money said yes: the apology does not wait for that.
4. Alerts and what to do about each are in `docs/runbooks/`. An alert without an entry there gets one after the first time.
5. A routine someone has explained twice gets written down. The third time, ask whether a script or an action could do it.
   `every: month` in its header puts it on its owner's board. `makes: business/report` counts from the newest report. A job that
   leaves no file carries `last: <date>`: change it each time. `every: request` starts when somebody asks.
6. Every incident ends with one change that a machine checks: a test, an alert or a guard. "Be more careful" is not one. It is a change of
   its own (the build skill) or a request to whoever can make it, and the record names it.

## Fresh eyes ask
- Notice: does a customer know what to do after reading only the first two sentences?
- Routine: could someone do it on their first day, without asking?

## A person does
Runs `risky` actions, sends notices. Whoever decides about money decides on compensation.

## What we learned
