## 1. Rule and code

- [x] 1.1 Update POL-CREDIT-001 in this change's spec (check: `openspec validate raise-topup-maximum --strict`)
- [ ] 1.2 Raise the maximum in src/topup.ts (check: the POL-CREDIT-001 tests pass)
- [ ] 1.3 Update the "An amount over the maximum" test to 5,010 (check: tests/flows/topup.spec.ts)

## Workflow follow-up

- Rebase on main, check that every task is done, then `openspec archive raise-topup-maximum -y` and `openspec validate --all --strict`.
