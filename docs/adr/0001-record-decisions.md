---
status: accepted
date: 2026-12-20
decision-makers: vibe-working maintainers
---

# Record decisions as short files in docs/adr/

## Context and Problem Statement

Agents and new people both arrive without the history of the project. Why a stack, a host or a data shape was chosen
gets lost in chat logs, and the next change undoes it by accident.

## Considered Options

* A decision record per decision in docs/adr/ (MADR format)
* Decisions in pull request descriptions only
* A wiki outside the repository

## Decision Outcome

Chosen option: "A decision record per decision in docs/adr/ (MADR format)", because it is versioned with the code,
reviewed in the same pull request, and an agent reads it without any connection to outside tools.

### Consequences

* Good, because a change that contradicts a record is visible in review.
* Bad, because records go stale unless a superseding record is written. The reviewer asks for one when a change reverses a decision.

### Confirmation

A change of product/data.yaml, product/services.yaml or the stack comes with a record (openspec/config.yaml asks for it).

## When to look at this again

* If records are written but nobody reads them before changing the things they cover.
