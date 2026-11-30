# Contract: `POST /api/payments` as Mobile uses it (WS5)

Source: `zapzone-backend@2bbd0fa` `PaymentController::store`. The Backend is unchanged. All values below are
synthetic.

## Request bodies (receipt-less bodies frozen at `b738211`)

### M1 and M2 (`bookingPaymentBody`)

```json
{ "payable_id": 501, "payable_type": "booking", "customer_id": 77, "location_id": 3,
  "amount": 40, "currency": "USD", "method": "in-store", "status": "completed",
  "notes": "In-store payment for booking BK-TEST",
  "external_reference": "TEST-0001" }
```

- M2, M3 and M4 pass no notes or reference, so `notes` is "Recorded from analytics app".
- `customer_id` and `location_id` are omitted from the JSON when null, as today.

### M5 (`orderCashPaymentInput` → `ticketOrderPaymentBody`)

```json
{ "currency": "USD", "status": "completed", "payable_id": 88, "payable_type": "ticket_order",
  "amount": 25, "method": "in-store", "location_id": 3, "customer_id": 77,
  "notes": "Collected at creation for order ORD-TEST", "external_reference": "TEST-0002" }
```

### M6 (`orderVenuePaymentInput` → `ticketOrderPaymentBody`)

This is M5's body without `customer_id`, with `notes: "Venue payment for order ORD-TEST"`.

`external_reference` is always last, and only when valid and shown. The request carries `redactErrorReport: true` (a
client option, not sent to the server).

## Reply → outcome

| Reply | Source | Outcome |
|---|---|---|
| 201 `{success:true, message, data:{id, payable_type, payable_id, amount:"40.00", method, status:"completed", external_reference, …}}`, consistent | L402–406 | recorded |
| 200 `{success:true, message:"Payment already exists", data:{…}}`, consistent | L227–230 | recorded, `matchedExisting` |
| 200 with any other message, consistent | — | recorded, `matchedExisting` (the status decides) |
| 201 with "Payment already exists", or 200 with "Payment created successfully" | — | **unknown** (contradiction) |
| Any other 2xx, or a status the wrapper didn't report | — | **unknown** |
| Receipt sent, `data.external_reference` absent, null or blank | `Payment.php` L33–37 | recorded, `receiptNotSaved` |
| `null` or non-object body; `success !== true`; no or invalid `data.id`; any present identity field contradicting the request | — | unknown |
| 409 with `error_code: "DUPLICATE_RECEIPT"` | L253–266 | duplicate |
| 409 otherwise | — | unknown |
| 403 `{success:false, message:string}` | `EnsureStaff`, `denyForeignRecord`, `guardCompanyAccess` | rejected |
| 422 `{message:string, errors:{…non-empty}}` | Validation | rejected |
| 403 or 422 with any other body | — | unknown |
| 401 | Auth | global teardown (never settles) |
| 0, 5xx, other statuses, a non-`ApiError` throw | — | unknown |

## Client error report message

| Request | Reply | Reported message |
|---|---|---|
| Any | Body `error_code === "DUPLICATE_RECEIPT"` | `Duplicate receipt refused` |
| `redactErrorReport` | Other non-2xx | `Payment recording refused (status 422; fields amount)`; fields only from the endpoint's allowlist; no server code |
| Unmarked | Other non-2xx | Unchanged: `data.message`, or `Request failed with status N` |
| Any | Transport failure | Unchanged fixed text |
