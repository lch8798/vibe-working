import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { rmSync, cpSync } from 'node:fs';
import { KIT, ROOT, sandbox, repo, sh, write } from './helpers.mjs';

const TRACE = join(KIT, 'trace.mjs');
let box, n = 0;
before(() => { box = sandbox(); });
after(() => box.cleanup());

const policy = `## Requirements

### Requirement: POL-BILL-001 Credits are bought in whole units
The system SHALL sell credits in whole units only.

#### Scenario: A fractional amount is refused
- **WHEN** a person asks for 1.5 credits
- **THEN** the purchase is refused
`;
const flow = `## Requirements

### Requirement: Checkout
People SHALL pay for credits.

#### Scenario: Pays with a saved card
- **WHEN** a person pays with a saved card
- **THEN** the credits arrive
`;
const base = {
  'openspec/specs/policies/billing/spec.md': policy,
  'openspec/specs/flows/checkout/spec.md': flow,
  'tests/billing.test.ts': "test('POL-BILL-001 refuses fractions', () => {});\n",
  'tests/flows/checkout.spec.ts': "test('Pays with a saved card', () => {});\n",
  'src/credits.ts': '// policy: POL-BILL-001\nexport {};\n',
  'product/screens.yaml': '- id: checkout\n  states:\n    - name: empty\n    - name: paid\n',
  'product/flows.yaml': 'flows:\n  - id: checkout\n    policies: [POL-BILL-001]\n    steps:\n      - screen: checkout\n        states: [empty, paid]\n',
};
function trace(files, remove = []) {
  const root = repo(box, `t${n++}`, { ...base, ...files });
  for (const f of remove) rmSync(join(root, f));
  return sh(root, box.env, process.execPath, [TRACE]);
}

test('passes when docs, specs and tests point at each other', () => {
  const r = trace({});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 policies, 1 flows/);
});

test('a policy needs a test with its id', () => {
  assert.match(trace({}, ['tests/billing.test.ts']).stderr, /POL-BILL-001 \(policies\/billing\) has no test/);
  assert.match(trace({ 'openspec/specs/policies/billing/spec.md': policy.replace('POL-BILL-001 ', '') }).stderr, /must start with POL-<AREA>-<three digits>/);
});

test('only test names count: an id in a comment, a helper or a skipped test proves nothing', () => {
  const missing = /POL-BILL-001 \(policies\/billing\) has no test/;
  for (const text of [
    "// test('POL-BILL-001 refuses fractions', () => {});\ntest('refuses fractions', () => {});\n",
    "/* POL-BILL-001 */ test('refuses fractions', () => {});\n",
    "const why = 'POL-BILL-001';\ntest('refuses fractions', () => { expect(why).toBeTruthy(); });\n",
    "test.skip('POL-BILL-001 refuses fractions', () => {});\n",
    "xit('POL-BILL-001 refuses fractions', () => {});\n",
    "test('POL-BILL-0010 something else', () => {});\n",
  ]) assert.match(trace({ 'tests/billing.test.ts': text }).stderr, missing, text);
  for (const [file, text] of [
    ['tests/refunds.test.ts', "describe('refunds', () => {\n  it(\n    'pol-bill-001: refuses fractions // even with a comment mark',\n    () => {},\n  );\n});\n"],
    ['billing/credits_test.go', 'package billing\n\nfunc TestPOL_BILL_001_RefusesFractions(t *testing.T) {}\n'],
    ['billing/credits_test.go', 'package billing\n\nfunc TestCredits(t *testing.T) {\n\tt.Run("POL-BILL-001 refuses fractions", func(t *testing.T) {})\n}\n'],
    ['tests/test_credits.py', '# POL-BILL-002 is not here yet\ndef test_pol_bill_001_refuses_fractions():\n    pass\n'],
    ['tests/credits.rs', '#[test]\nfn pol_bill_001_refuses_fractions() {}\n'],
    ['spec/credits_spec.rb', 'RSpec.describe "credits" do\n  it "POL-BILL-001 refuses fractions" do\n  end\nend\n'],
  ]) {
    const r = trace({ [file]: text }, ['tests/billing.test.ts']);
    assert.equal(r.status, 0, `${file}: ${r.stderr}`);
  }
  assert.match(trace({ 'tests/credits.rs': '#[test]\n#[ignore]\nfn pol_bill_001_refuses_fractions() {}\n' }, ['tests/billing.test.ts']).stderr, missing);
});

test('code may only cite policies that exist or are in progress', () => {
  assert.match(trace({ 'src/refund.ts': '// policy: POL-BILL-002\n' }).stderr, /names a requirement that is neither/);
  const inProgress = trace({
    'src/refund.ts': '// policy: POL-BILL-002\n',
    'openspec/changes/add-refunds/specs/policies/billing/spec.md': '## ADDED Requirements\n\n### Requirement: POL-BILL-002 Refunds\nx\n',
    'openspec/changes/add-refunds/tasks.md': '- [x] 1.1 spec\n- [ ] 1.2 code\n',
  });
  assert.equal(inProgress.status, 0, inProgress.stderr);
});

test('screens are read as data: commented examples mark nothing, real marks must exist', () => {
  const commented = trace({ 'product/screens.yaml': '# - id: old\n#   marks:\n#     1: { testid: x, policy: POL-GONE-001 }\n- id: checkout\n  states:\n    - name: empty\n    - name: paid\n' });
  assert.equal(commented.status, 0, commented.stderr);
  const real = trace({ 'product/screens.yaml': '- id: checkout\n  states:\n    - name: empty\n    - name: paid\n  marks:\n    1: { testid: x, policy: POL-GONE-001 }\n' });
  assert.match(real.stderr, /product\/screens.yaml: "policy: POL-GONE-001" names a requirement that is neither/);
});

test('a folder with its own openspec/ is traced on its own, not from the root', () => {
  const r = trace({
    'examples/demo/openspec/specs/policies/x/spec.md': policy.replaceAll('POL-BILL-001', 'POL-DEMO-001'),
    'examples/demo/src/a.ts': '// policy: POL-DEMO-404\n',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 policies, 1 flows/);
});

test('every flow scenario has a test of the same name', () => {
  assert.match(trace({ 'tests/flows/checkout.spec.ts': "test('pays', () => {});\n" }).stderr, /scenario "Pays with a saved card" has no test/);
  assert.match(trace({ 'tests/flows/checkout.spec.ts': "// Pays with a saved card\ntest('pays', () => {});\n" }).stderr, /scenario "Pays with a saved card" has no test/);
  assert.match(trace({}, ['tests/flows/checkout.spec.ts']).stderr, /no test file at tests\/flows\/checkout.spec.ts/);
});

test('product flows name screens and states that exist', () => {
  const r = trace({ 'product/flows.yaml': 'flows:\n  - id: checkout\n    steps:\n      - screen: receipt\n      - screen: checkout\n        states: [failed]\n' });
  assert.match(r.stderr, /step screen receipt is not in product\/screens.yaml/);
  assert.match(r.stderr, /checkout has no state "failed"/);
});

test('a change with every task checked must be archived', () => {
  const r = trace({ 'openspec/changes/done-thing/tasks.md': '- [x] 1.1 a\n- [x] 1.2 b\n' });
  assert.match(r.stderr, /change done-thing has every task checked but is not archived/);
});

test('the example in examples/credit-topup passes', () => {
  const root = repo(box, 'example', {});
  cpSync(join(ROOT, 'examples/credit-topup'), root, { recursive: true });
  const r = sh(root, box.env, process.execPath, [TRACE]);
  assert.equal(r.status, 0, r.stderr);
});
