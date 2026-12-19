# Example: buying credits

A worked example of how one small feature moves through this kit. Nothing here runs as an app: it shows the shape of
the files an agent writes for you, so you can see how they point at each other. `tools/kit/trace.mjs` passes on it
(the kit's own tests check that).

| File | What it is |
| --- | --- |
| [product/flows.yaml](product/flows.yaml) | The flow "topup": its steps, screens, states and the rule it follows |
| [product/screens.yaml](product/screens.yaml) | The two screens and the states each one can be in |
| [openspec/specs/policies/credit/spec.md](openspec/specs/policies/credit/spec.md) | Business rule POL-CREDIT-001, written as a requirement with scenarios |
| [openspec/specs/flows/topup/spec.md](openspec/specs/flows/topup/spec.md) | The flow's behavior: what must happen after a payment |
| [openspec/changes/raise-topup-maximum/](openspec/changes/raise-topup-maximum/) | A change in progress: raising the maximum. It changes the rule's sentence, so the owner reviews it |
| [src/topup.ts](src/topup.ts) | The code that enforces the rule, with a `policy: POL-CREDIT-001` comment |
| [tests/flows/topup.spec.ts](tests/flows/topup.spec.ts) | One test per scenario, named exactly like the scenario |
| [tests/policies.test.ts](tests/policies.test.ts) | Unit tests that carry the rule's id in their names |

How the links are checked:

```mermaid
flowchart LR
  F[product/flows.yaml] -->|steps name| S[product/screens.yaml]
  F -->|policies| P[specs/policies/credit]
  C[src/topup.ts<br/>policy: POL-CREDIT-001] -->|must exist| P
  P -->|id in a test name| T1[tests/policies.test.ts]
  FL[specs/flows/topup] -->|scenario names| T2[tests/flows/topup.spec.ts]
```

Try it: `cd examples/credit-topup && node ../../tools/kit/trace.mjs`, then rename a scenario in
`openspec/specs/flows/topup/spec.md` and run it again. (From the repository root, the trace leaves this folder out:
a folder with its own `openspec/` is a project of its own.)
