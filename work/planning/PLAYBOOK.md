---
title: Planning
does: Turns a problem into a decision about what to make, and in which order
owner: ""              # who decides here; empty means the repository's owner
kinds:
  idea:
    what: A problem worth solving in the product, and the smallest way to find out (a price or a deal is a business case)
    sections:
      Problem: Who has it, how often, and what it costs them in time or money
      Evidence: What people did or paid, strongest first. "They liked it" is the weakest
      Smallest try: What we could put in front of someone within a week
      Done when: A number, or a result anyone can see
      Not now: What this leaves out on purpose
      Decision: Yes, no or later, who decided, and why
  research:
    what: What we learned from talking to people or watching them
    dated: true
    sections:
      Question: What we wanted to know, and which decision waits for it
      Who we asked: How many, and what kind of people. No names or addresses
      What they did and said: What they did before what they said, quotes word for word
      What it means: What changes for us
      Still unknown: And how to find out
  meeting:
    what: What a meeting decided, and who does what next
    dated: true
    sections:
      Decisions: One line each, with who decided
      Next steps: "One line each, and it shows on that person's board: - [ ] @who: what, by 2027-01-15"
      Open questions: And who answers them
---
# Planning

## Ask for things like
"Customers keep asking for team accounts. Is it worth it?" "Write up the five interviews." "What did we decide yesterday?"
"What should we build next?"

## How we do it
1. A new product, or a first brief: `/plan-product`. This playbook is for everything after that.
2. Start from the problem, not from the feature someone named. Ask what they did the last time it hurt.
3. Look in `work/support/`, `work/sales/` and `work/data/` for evidence before asking anyone: it is often written down already.
4. Offer two or three ways, one of them the smallest, with a recommendation. A person chooses.
5. A yes becomes work: a change to the product is `/build`, which writes the spec first. More than one area: a project
   in `work/projects/`.
6. To choose what comes next, compare ideas by what they are worth to how many people, and how sure we are. Say which of
   the two is a guess.
7. Meeting notes hold decisions and next steps, and carry the day of the meeting (`work.mjs new planning meeting <name> --date`).
   The recording and the full transcript stay out of the repository. In the next meeting, check the boxes that are done.
8. A question that was decided before: go on with that piece. Say what was decided and why, add what is new, and let the person decide again.

## Fresh eyes ask
- Could someone who was not there explain the problem to a customer after reading this?
- Which sentence is a guess that reads like a fact?
- What would make us stop?

## A person does
Chooses what is built, in which order, and what is dropped.

## What we learned
