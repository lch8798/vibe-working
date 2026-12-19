import { describe, expect, it } from 'vitest';
import { topupProblem } from '../src/topup';

describe('POL-CREDIT-001 Credits are bought in steps of 10', () => {
  it('POL-CREDIT-001 refuses an amount that is not a multiple of 10', () => {
    expect(topupProblem(15)).toBe('step');
  });
  it('POL-CREDIT-001 refuses an amount over the maximum', () => {
    expect(topupProblem(1_010)).toBe('max');
  });
  it('POL-CREDIT-001 accepts 10 and 1,000', () => {
    expect(topupProblem(10)).toBeNull();
    expect(topupProblem(1_000)).toBeNull();
  });
});
