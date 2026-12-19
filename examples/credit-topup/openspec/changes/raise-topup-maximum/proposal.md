## Why

Business customers buy more than 1,000 credits at once and now split their purchase into several payments.

## What Changes

- POL-CREDIT-001: the maximum per purchase goes from 1,000 to 5,000 credits.

## Impact

- Zones: `openspec/specs/policies/credit/` is yellow (the AI reviewer reads the sentence); `src/topup.ts` is yellow.
- Product files: none.
- Out of scope: invoices for business customers (the brief's "Not in the first version").
