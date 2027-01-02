---
title: Data
does: Answers questions with numbers, and makes sure everyone counts the same way
owner: ""
kinds:
  analysis:
    what: An answer to a question, from numbers
    dated: true
    sections:
      Question: And the decision it is for
      Answer: One sentence, with how sure we are
      How we counted: The source, the period, what was left out, and the query or formula
      Numbers: A small table or chart that shows the answer
      What could be wrong: The other explanations you checked, and those you could not
      What to do: One recommendation
  tracking:
    what: What we record about how people use the product, and why
    sections:
      Question it answers: No question, no event
      Events: A table with the name, when it is sent, what it carries, and an example
      Personal data: What is personal in it, who sees it, when it is deleted
---
# Data

## Ask for things like
"Why did sign-ups drop last week?" "How many customers top up twice?" "What should we measure for the launch?"

## How we do it
1. Ask what will be decided with the answer. Often a rough number today beats an exact one next week.
2. Use the definitions in `work/facts/metrics.yaml`. A new number gets a definition there first: name, how it is counted, from where.
3. Read only, with the read connection the owner set up (`product/services.yaml`, `agent_read`). If there is none, say which numbers you
   need and let a person export them. Never look for production credentials.
4. Before you explain a drop, check that it is real: is the tracking broken, is the day complete, was there a holiday, did last week have a peak?
5. Compare like with like: the same weekdays, the same kind of customers. Give counts next to percentages. Below about 30 cases, say "too few to tell".
6. Two things that move together are a hint, not a cause. Say what would prove it.
7. Keep the query next to the piece, so the number can be made again. Keep totals here, never rows about people.

## Fresh eyes ask
- Could someone else get the same number from what is written here?
- Is the chart's axis honest, and does its title say the finding?
- Would the opposite conclusion fit the same numbers?

## A person does
Gives access, decides what to record about people.

## What we learned
