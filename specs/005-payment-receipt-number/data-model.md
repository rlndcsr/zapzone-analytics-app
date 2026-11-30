# Data Model: Payment Receipt Number and Duplicate Payment Handling (WS5)

No persisted data model changes. These are the in-app shapes.

## ReceiptNumber

| Field / rule | Value |
|---|---|
| `ReceiptNumber.value` | `string.trim()` |
| `ReceiptNumber.maxLength` | 100 Unicode code points (`Array.from(value).length`), checked after trimming; never truncated |
| `ReceiptNumber.absent` | Empty after trimming → the key is omitted |
| `ReceiptNumber.sent` | Only when the field is shown at submission (Input Placement "Sent when") |
| `ReceiptNumber.display` | `receiptNumberOf(raw)`: a non-empty string after trimming, or `null` |
| `ReceiptNumber.csv` | `quoteCsvCell(csvSafeCell(value))` |
| `ReceiptNumber.neverIn` | Report messages, console output, storage, guard registry, notes |

## RecordingReply

`{ status: number | null; body: unknown }`: a resolved request, with its status from `apiRequest`'s
`onSuccessStatus`. 201 means new, 200 means matching existing, and anything else is unknown.

## RecordingFailure

`{ status: number; body: unknown } | null`. Here `null` means a non-`ApiError` throw, and `body` is `undefined` for
status 0. It is built only by `describeRecordingError` in `paymentsService.ts`.

## ExpectedRecording

`{ payableType: "booking" | "ticket_order"; payableId: number; amount: number; method: "in-store"; receipt: string | null }`.
It is held only for the duration of one call, and never stored.

## RecordingOutcome

```ts
| { kind: "recorded"; paymentId: number; matchedExisting: boolean; receiptNotSaved: boolean }
| { kind: "rejected"; reason: string | null }
| { kind: "duplicate"; reason: string | null }
| { kind: "unknown" }
```

## GuardedOutcome = RecordingOutcome | guard results

```ts
| { kind: "blocked" }                                   // same owner + key in flight; nothing sent
| { kind: "needsAcknowledgement"; amount: number }      // marked and not acknowledged; nothing sent
| { kind: "stale" }                                     // session changed before the reply; nothing shown or stored
```

## RecordingGuard (module memory)

| Field | Shape |
|---|---|
| `RecordingGuard.flight` | Its own `createSingleFlight()` instance (Feature 002 helper) |
| `RecordingGuard.marks` | `Map<"type:id", { owner: string; amount: number; at: number }>` |

| Event | Lock | Mark |
|---|---|---|
| Attempt on a marked key without acknowledgement | Not taken | Unchanged; `needsAcknowledgement` |
| Attempt while the same owner holds the key | Refused; `blocked` | Unchanged |
| Reply after the owner changed | Released by ticket | Unchanged; `stale` |
| `unknown` | Released | Set `{owner, amount, at}` |
| `unknown` when a mark exists | Released | Kept unchanged (earliest attempt) |
| `recorded`, new (201), acknowledged attempt | Released | Deleted |
| `recorded` matching existing (200), `rejected` or `duplicate` | Released | Kept |
| Any outcome when no mark existed | Released | n/a |
| A new owner's attempt | n/a | Other owners' marks pruned |

## PaymentRow

`PaymentRow.receiptNumber: string | null` comes from `RawPayment.external_reference?: unknown`.
- Table column `receipt` ("Receipt #", Identifiers, after Transaction) is in `DEFAULT_PAYMENT_COLUMNS`.
- Detail row "Receipt Number" is shown when present.
- A search clause is added.
- The CSV column "Receipt #" goes after "Transaction".
