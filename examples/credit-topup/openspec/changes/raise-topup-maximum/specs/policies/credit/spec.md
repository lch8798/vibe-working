## MODIFIED Requirements

### Requirement: POL-CREDIT-001 Credits are bought in steps of 10
A purchase SHALL be a multiple of 10 credits, at least 10 and at most 5,000.
Why: the payment provider's fee bands; business customers buy up to 5,000 at once. Shown on SCR-TOPUP, mark 1.

#### Scenario: An amount that is not a multiple of 10
- **WHEN** a customer enters 15 credits
- **THEN** the pay button is off and "Buy in steps of 10" is shown

#### Scenario: An amount over the maximum
- **WHEN** a customer enters 5,010 credits
- **THEN** the pay button is off and the maximum is shown
