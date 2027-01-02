---
title: Sales
does: Helps the right customers decide to buy, and keeps every promise one the product can keep
owner: ""
kinds:
  one-pager:
    what: One page a buyer can pass on inside their company
    goes_out: true
    sections:
      Who it is for: The buyer, and the person they have to convince
      Text: Their problem, what changes, the proof, the price, how to start
      Next step: One
  proposal:
    what: An offer to one customer
    goes_out: true
    sections:
      Their situation: In their words, from the last conversation
      What we offer: What they get, by when, and what we need from them
      Price: With the period, taxes, and until when it holds
      Not included: So nobody is surprised later
      Next step: What, who, by when
  quote:
    what: What it costs one customer, ready for them to approve
    dated: true
    goes_out: true
    sections:
      For whom: The company, what they asked for, and who quotes (work/facts/company.md)
      Items: A table with each item, how many, the price, tax and the total. Add it up twice
      Terms: How and when they pay, and until when the price holds
      Not included: So nobody is surprised later
      Next step: What they do to say yes
  email:
    what: A first mail, a follow-up or a series
    goes_out: true
    sections:
      To whom: What kind of person, and why now
      Text: One reason to answer, one question. Short enough for a phone
      If there is no answer: When, and what is new in the next one
  deal:
    what: Where one deal stands
    sections:
      What they need: And what happens if they do nothing
      Who decides: Roles, not names
      Where it stands: The last thing that happened, with its date
      What could stop it: And what we do about it
      Next step: What, who, by when
---
# Sales

## Ask for things like
"I meet a chain with 40 shops tomorrow. Prepare me." "Write the proposal." "They say it is too expensive." "Which deals are stuck?"

## How we do it
1. Before a meeting: what they do, what we know and agreed (`work/sales/`; are they a customer already?), three questions to ask,
   the objection to expect with an honest answer, and the next step to aim for. Half a page, given in the conversation.
2. Prices, limits and features come from facts: `POL-` rules, `contract:` values, `CLM-` claims. What the product does today is a flow
   that is `done` in `product/flows.yaml`. A planned feature is not a feature: say "planned" only if the owner agrees, never with a date.
3. A discount, a special term, a yearly price or a deadline is decided by the person who decides about money, not by whoever sells
   (the first line of `work.mjs areas` names them). Look in `work/business/` for what they decided already. Then write it
   into the header: `numbers: { "20%": "agreed by <name>, <date>" }`. Totals you worked out go there too, with how.
4. "Too expensive" is a question about value: go back to what the problem costs them. If it really does not fit, say so.
5. After every conversation update the deal: what changed, and the next step. A deal without a next step is stuck.
6. Company names are fine here. People's names, addresses and phone numbers stay in the CRM or the mailbox.
7. An objection you hear twice goes into `work/facts/customers.md`. A missing feature you hear twice becomes an idea in `work/planning/`.

## Fresh eyes ask
- As the buyer's boss, who was not in the meeting: what is this, what does it cost, what do I have to do?
- Does it promise anything the product does not do today?
- Is it about them, or about us?

## A person does
Talks to the customer, sends, agrees to prices and terms, signs.

## What we learned
