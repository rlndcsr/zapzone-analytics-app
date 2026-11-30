# Consumed Contract: `applied_fees` Rows by Endpoint (Backend `2bbd0fa`)

Mobile consumes this contract and doesn't change it.

**A2 (re-verified at implementation):** explicit `fee_support_id: null` is accepted on every create endpoint, because
`nullable` allows it. The only Backend reader is `AccountingReportService::isTaxCharge`, which guards with `!empty`.
Web and `CustomPackagePricer` already store `null`. The rules are `sometimes|nullable|integer` on
`applied_fees.*.fee_support_id`, with no existence or tenant check (KL-PRICE-012). Keys without a rule are stripped
(the validator factory sets `excludeUnvalidatedArrayKeys = true`). All examples use synthetic data.

## Create: `POST /api/bookings` (Create Booking wizard; Manual Booking for packages)

```jsonc
"applied_fees": [
  { "fee_name": "Service Fee", "fee_amount": 4.5,  "fee_application_type": "additive",  "fee_support_id": 11 },
  { "fee_name": "Service Fee", "fee_amount": 1.75, "fee_application_type": "additive",  "fee_support_id": 12 },
  { "fee_name": "Venue Fee",   "fee_amount": 2.0,  "fee_application_type": "inclusive", "fee_support_id": null }
]
```

- The third row's breakdown entry had no valid id, so it is sent as `null` (Web parity); before this change it would
  have been `0`.
- Custom-package bookings are unchanged: `fee_support_id: null`, from `toAppliedFees`.

## Create: `POST /api/attraction-purchases` and `POST /api/event-purchases`

These use the same row shape as booking create:

```jsonc
"applied_fees": [
  { "fee_name": "City Tax", "fee_amount": 1.2, "fee_application_type": "additive", "fee_support_id": 7 }
]
```

## Update: `PUT /api/bookings/{id}` (Edit Booking, from the reprice `persist_fees`)

```jsonc
"applied_fees": [
  { "fee_name": "Service Fee", "fee_amount": 4.5, "fee_application_type": "additive",
    "fee_label": "4.5%", "fee_calculation_type": "percentage", "fee_support_id": 11 }
]
```

- `fee_label` and `fee_calculation_type` are sent only when non-null, as today.
- `fee_support_id` is sent only when the quote row's id is valid; otherwise the key is omitted.
- When the server reprices the update itself, it replaces these rows with its own.

## Update: `PUT /api/attraction-purchases/{id}` and `PUT /api/event-purchases/{id}`

```jsonc
"applied_fees": [
  { "fee_name": "City Tax (renamed)", "fee_amount": 2.5, "fee_application_type": "additive", "fee_support_id": 7 },
  { "fee_name": "Legacy fee",         "fee_amount": 1.0, "fee_application_type": "additive" },
  { "fee_name": "Late fee",           "fee_amount": 5.0, "fee_application_type": "additive" }
]
```

- **Row 1**: a stored row, edited, keeps its id.
- **Row 2**: a historical stored row without an id stays without one.
- **Row 3**: a manual "+ Add Fee" row carries no id.

## Not applicable

| Flow | Reason |
|---|---|
| `POST /api/ticket-orders` (bulk) | The server builds the rows (`TicketOrderPricer`), with ids |
| Memberships, gift cards | No `applied_fees` |
| Server-repriced booking updates | The server replaces the rows with its own, with ids |
