# policies/credit Specification

## Purpose

How much credit can be bought at once. The payment screen and the server both follow this rule.

## Requirements

### Requirement: POL-CREDIT-001 Credits are bought in steps of 10
A purchase SHALL be a multiple of 10 credits, at least 10 and at most 1,000.
Why: the payment provider's fee bands. Shown on SCR-TOPUP, mark 1.

#### Scenario: An amount that is not a multiple of 10
- **WHEN** a customer enters 15 credits
- **THEN** the pay button is off and "Buy in steps of 10" is shown

#### Scenario: An amount over the maximum
- **WHEN** a customer enters 1,010 credits
- **THEN** the pay button is off and the maximum is shown
