---
title: Finance
does: Keeps an eye on the money coming in and going out
owner: ""
kinds:
  budget:
    what: What we plan to spend, on what
    sections:
      Period: From when to when, and what it is for
      Items: A table with the item, what belongs in it, the amount, how sure it is, and who decides about it
      Assumptions: What the plan relies on
      Cut first: What goes if less comes in
  month:
    what: A look at one month, planned against actual
    dated: true
    sections:
      In three sentences: How we are doing, and how long the money lasts
      Numbers: Planned, actual, difference
      Unusual: What is new, doubled, or missing
      Needs a person: 'Payments, questions, decisions. "- [ ] @who: what, by 2027-03-10" puts one on their board'
  spend:
    what: A purchase or a subscription someone has to approve
    dated: true
    sections:
      What and why: What we buy, for whom, and what happens without it
      Cost: The total with tax, once or every month, until when, and which line of the budget it comes from
      Looked at: Two or three offers with a link and the day, and why this one
      Decision: What was decided, by whom
---
# Finance

## Ask for things like
"What do we spend on tools?" "Compare March with the plan." "Can we afford a second person in support?" "I need three laptops, who approves that?"

## How we do it
1. Work from exports a person gives you. Bank files, invoices and payrolls stay out of the repository. Only totals by item come in.
   What is on the account stays in the conversation too: the report says how many months it lasts.
2. Every amount has a currency, a period, and whether tax is included (what left the bank account usually includes it). Count by the day it
   was paid, unless your books do it otherwise, and say which. An amount in another currency counts with what left the account for it:
   not known yet, it stands beside the total and not in it. Refunds to customers make revenue smaller: they are not spending.
   A month that is not over says until which day, and goes on in the same file until it is closed.
3. Add it up in two ways, by item and by date or month. If the two differ, find out why before you write a sentence about it.
4. Compare what services cost with `product/services.yaml` (price, cap, monthly cost). Each difference is a finding, with the date of the
   bill. The owner decides what the file says from then on, above all about a cap.
5. "Can we afford it" is answered in months: how long the money lasts without it, and with it. That needs the balance: ask for it, and
   without it say that you cannot tell.
6. A purchase is approved by whoever decides about that line of the budget. No line for it? Then by whoever decides about money (the first
   line of `work.mjs areas`). They are the piece's `owner`, and their yes is the `ok` in the header: not the yes of the person who
   asks. Another amount, offer or term needs a new yes. Write down when a subscription renews and until when it can be cancelled.
7. Taxes, filings and accounting rules: prepare the numbers and the questions. An accountant answers them.

## Fresh eyes ask
- Does every total match its parts?
- Which amount would surprise the owner? Is it in the first three sentences?

## A person does
Pays, files, signs, talks to the bank and the accountant.

## What we learned
