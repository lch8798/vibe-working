---
title: Support
does: Gets customers unstuck, and tells the rest of us what keeps going wrong
owner: ""
kinds:
  answer:
    what: A help article or a saved reply for a question that comes back
    goes_out: true
    sections:
      Question: As customers ask it, in several wordings
      Answer: The answer first, then the steps, as short as possible
      When this does not help: What to send us, and never a password or a card number
  digest:
    what: What customers said this week or month, and what to do about it
    dated: true
    sections:
      Numbers: How many, about what, compared with the last time
      What came up most: With the cause, as far as we know it
      In their words: Quotes without names
      What we ask other areas: Each with its request in docs/requests/
---
# Support

## Ask for things like
"A customer says she was charged twice. What do I answer?" "Write a help page about limits." "What did people complain about in May?"

## How we do it
1. One customer's reply is written in the conversation and sent by a person. It is not saved here: it is about someone.
2. A reply says what happened, what we do now and by when, and what they can do in the meantime. Name the trouble it caused
   them before the explanation. Never blame them.
3. Look up the rule before you answer: `openspec/specs/policies/` for limits, refunds and exceptions, `openspec/specs/flows/` for what the screens do.
   What the rules allow, you may offer. Beyond that a person decides.
4. If the product does not do what the spec says, it is a bug: write it (`work/qa/`, kind `bug`) and ask development with `/request`.
   Money or data involved: tell the owner now.
5. The third time the same question comes, write an answer. If the screen could have answered it, ask design or development for that.
6. In a digest, count first and quote second. One loud customer is not a trend.

## Fresh eyes ask
- As an upset customer: do I know what happens next, and when?
- Can the steps be followed on a phone, by someone who does not know our words for things?

## A person does
Sends the reply, decides on refunds and exceptions outside the rules, calls back.

## What we learned
