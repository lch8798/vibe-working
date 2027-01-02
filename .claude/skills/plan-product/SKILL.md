---
name: plan-product
description: Product planning interview. Fills in product/brief.md and drafts the flows, rules, data and outside services through questions, without writing code. Use for "let's plan", "what should we build", "write the brief".
disable-model-invocation: true
---
<!-- The question paths, checking premises, stopping after the alternatives and the stop line follow gstack's office-hours
(MIT, Copyright (c) 2026 Garry Tan), rewritten for this kit. -->
Rules: no code, settings or packages here. Write only in product/, openspec/changes/ and work/facts/customers.md.
One question at a time. Quote what the person says, mark your own suggestions with (suggested). For anything unknown,
write "unknown" and how to find out. Write in the language the person uses.

## 1. Where the product stands
Ask first: "Has this produced a real result yet? Someone who paid, or someone who used it this week without being asked?"
Pick questions by the answer. Do not ask all of them.
- Idea → 2, 3, 4 (skip 1 when there is no result yet)
- Someone used it → 2, 4, 5
- Someone paid → 4, 5, 6
- A tool for yourself, to learn, or for fun → the questions in 7

1. Evidence of need: not "interested", but the strongest sign that someone would really be stuck if this disappeared tomorrow?
2. Today's way: how do those people cope with this now, however clumsily? What does that cost them in time or money?
3. The one person: think of the one person who needs this most. What do they do, and what goes wrong for them?
4. The smallest first version: what is the smallest version someone would actually pay for this week?
5. What you watched: have you watched someone use it without help? What surprised you?
6. Three years out: as the world changes, will this be needed more or less?
7. For your own tool: what is the most exciting version? Whom do you want to show it to? What is the fastest way to use or show it? How does it differ from the closest thing that exists?

## 2. Scope (every stage)
- Who is affected? What happens now, and what should happen? Why now?
- How will you know it is done? (a number, or a result you can see)
- What is not in this version?
- Does it need payments, sign-up, account deletion, password reset, a "no permission" screen? (Adding them later means rebuilding.)

## 3. Premises
List the premises you heard, numbered ("P1 people use it on a computer"), and check each with the person.

## 4. Paths (stop)
Write two or three different paths: the smallest version (ships fastest), the structure that lasts, and a different way of
seeing it (if there is one). For each: two lines of summary, size (small, medium, large), risk (low, medium, high), pros, cons.
Recommend one with a one-line reason, and **stop**. Do not go on before the person chooses, even when the answer looks obvious.

## 5. Write
When the person has chosen:
- product/brief.md: every field. Success criteria numbered from SC-001; the stop line is one date and one number.
- product/flows.yaml: each flow with an id (lowercase letters and -), steps with screens, policy ids, depends_on.
- One OpenSpec change per flow: `openspec new change <id>`, then only proposal.md and the deltas under specs/ (the design and
  tasks are written in the workspace when it is built). A business rule goes as ADDED into the change of the first flow that needs it.
- Drafts of product/screens.yaml, data.yaml and services.yaml.
- work/facts/customers.md: the people this is for, from what they did and said. Marketing, sales, support and design start there.
- Laws and regulations (privacy, consumer protection, advertising, industry rules): do not judge them. List the questions to
  check with a professional under "Assumptions" in the brief.
Finally run `openspec validate --all --strict`, and ask the person to read product/brief.md.
Then suggest the first flow to build: "Type /build <flow id>".
