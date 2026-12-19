# flows/topup Specification

## Purpose

Buying credits: from choosing an amount to seeing the new balance.

## Requirements

### Requirement: The balance grows as soon as the payment succeeds
When the payment provider approves a payment, the new balance SHALL be shown within the same flow. Amounts follow POL-CREDIT-001.

#### Scenario: Payment succeeds
- **WHEN** a customer pays for 10 credits on SCR-TOPUP
- **THEN** SCR-TOPUP-DONE shows a balance 10 credits higher than before

#### Scenario: Payment is declined
- **WHEN** the payment provider declines the payment
- **THEN** the balance stays the same and SCR-TOPUP shows the failed state with a retry button
