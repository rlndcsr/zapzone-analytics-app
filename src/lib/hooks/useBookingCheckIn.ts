import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import { ApiError } from "../../lib/api";
import { getCurrentUser, getToken } from "../../lib/session";
import {
  checkInBooking,
  fetchBookingByReference,
  fetchBookingDetail,
  recordBookingPayment,
  scanBookingFromDetail,
  type BookingDetail,
  type ScanBooking,
} from "../../services/bookingsService";
import { recordPaymentGuarded } from "../../services/paymentsService";
import { checkReceiptNumber, receiptNumberError } from "../payments/receiptNumber";
import { recordKey, unconfirmedRecordingFor } from "../payments/recordingGuard";
import { blockedNotice, recordedNote, recordingNotice } from "../payments/recordingOutcome";
import { confirmDespiteUnconfirmed } from "../payments/unconfirmedPrompt";
import {
  checkInAllWaivers as checkInAllWaiversApi,
  checkInWaiver as checkInWaiverApi,
  fetchEntityWaivers,
  type EntityWaivers,
} from "../../services/waiversService";
import { parseBookingQr } from "../checkin/parseTicketQr";
// The phase/tone vocabulary every check-in flow shares.
import type { CheckInPhase, ResultTone } from "../checkin/checkInPhase";

export type { CheckInPhase, ResultTone };

/**
 * Where the booking on screen came from. The camera belongs to "scan" only —
 * a booking opened from a list must never mount the viewfinder, nor leave it
 * running when the booking is closed.
 */
export type CheckInOrigin = "scan" | "manual";

/** Terminal outcome rendered on the booking check-in result surface. */
export type BookingCheckInResult = {
  tone: ResultTone;
  title: string;
  message: string;
  booking: ScanBooking | null;
  actionLabel: string;
};

/**
 * Maps a non-checkable booking status to a blocked outcome, or `null` when the
 * booking is eligible. Mirrors the web scanner's gate: only `confirmed`
 * bookings can be checked in (pending must be paid → confirmed first).
 */
function gateStatus(
  status: string,
): Omit<BookingCheckInResult, "booking" | "actionLabel"> | null {
  switch (status) {
    case "confirmed":
      return null;
    case "checked-in":
      return {
        tone: "warning",
        title: "Already Checked In",
        message: "This booking has already been checked in.",
      };
    case "completed":
      return {
        tone: "warning",
        title: "Booking Completed",
        message: "This booking has already been completed.",
      };
    case "cancelled":
      return {
        tone: "error",
        title: "Booking Cancelled",
        message: "This booking has been cancelled and cannot be checked in.",
      };
    case "refunded":
      return {
        tone: "error",
        title: "Booking Refunded",
        message: "This booking has been refunded and cannot be checked in.",
      };
    case "pending":
      return {
        tone: "warning",
        title: "Payment Incomplete",
        message:
          "This booking isn’t confirmed yet. Payment must be completed before check-in.",
      };
    default:
      return {
        tone: "error",
        title: "Not Eligible",
        message: `This booking is not eligible for check-in (status: ${status}).`,
      };
  }
}

/** What Add Payment established; every non-recorded outcome was already shown to staff. */
export type AddPaymentResult =
  | {
      kind: "recorded";
      /** The server already held a matching payment and added nothing. */
      matchedExisting: boolean;
      /** The matching-payment or receipt-not-saved line, or null. */
      note: string | null;
    }
  | { kind: "notRecorded" };

const money = (n: number) => `$${n.toFixed(2)}`;

export type UseBookingCheckIn = {
  phase: CheckInPhase;
  review: ScanBooking | null;
  /** Full booking detail for the verify surface (null if the detail fetch failed). */
  reviewDetail: BookingDetail | null;
  /** Waivers connected to the booking under review (null while loading / on failure). */
  waivers: EntityWaivers | null;
  /** The review is open but its waiver lookup failed — unknown, not "none connected". */
  waiversFailed: boolean;
  /** Read the reviewed booking's waivers again after a failed lookup. */
  retryWaivers: () => Promise<void>;
  result: BookingCheckInResult | null;
  busy: boolean;
  /** True while an Add Payment request is in flight. */
  paying: boolean;
  /**
   * Id of the waiver whose check-in is in flight, "all" while Check In All
   * runs (null when idle).
   */
  checkingWaiverId: number | "all" | null;
  /** How the booking on screen was opened; drives where closing it returns to. */
  origin: CheckInOrigin;
  /**
   * Look a booking up and open its review. `origin` defaults to "scan" (the
   * camera's own callback shape); pass "manual" when opening a row from a list
   * so no camera is involved at any point.
   */
  handleScan: (decoded: string, origin?: CheckInOrigin) => void;
  /** Approve → check the customer in (same as confirm). */
  confirm: () => void;
  /**
   * Record an in-store payment (with an optional Receipt Number) against the
   * reviewed booking. Anything but a confirmed recording has already been told
   * to staff, and the form should keep its values.
   */
  addPayment: (amount: number, receipt: string) => Promise<AddPaymentResult>;
  /** Mark a connected waiver's participant as checked in, then refresh. */
  /** Resolves true once the check-in saved. */
  checkInWaiver: (waiverId: number) => Promise<boolean>;
  /** Check in every signed, not-yet-checked-in waiver on the booking (web's "Check In All"). */
  checkInAllWaivers: () => Promise<boolean>;
  /** Deny → decline check-in and return to the scanner. */
  deny: () => void;
  cancelReview: () => void;
  reset: () => void;
  /** Turn the camera on (web "Start Camera"). */
  startScanning: () => void;
  /** Turn the camera off, back to the landing state (web "Stop Camera"). */
  stopScanning: () => void;
};

/**
 * Owns the Booking check-in flow (QR parse → look up → status gate → confirm →
 * check-in), matching the web CheckIn.tsx workflow. Reuses the shared booking
 * services (same endpoints as the web) and reads auth from the session module.
 */
export function useBookingCheckIn(): UseBookingCheckIn {
  // Starts idle (camera off) behind the web's "Start Camera" button.
  const [phase, setPhase] = useState<CheckInPhase>("idle");
  const [review, setReview] = useState<ScanBooking | null>(null);
  const [reviewDetail, setReviewDetail] = useState<BookingDetail | null>(null);
  const [waivers, setWaivers] = useState<EntityWaivers | null>(null);
  const [result, setResult] = useState<BookingCheckInResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [checkingWaiverId, setCheckingWaiverId] = useState<number | "all" | null>(null);
  /**
   * How the booking on screen was opened. A scan belongs to the camera, so
   * leaving its review returns to the viewfinder; a booking opened from a list
   * never involved the camera, so leaving it must return to the landing state
   * instead of switching the camera on.
   */
  const [origin, setOrigin] = useState<CheckInOrigin>("scan");

  const processingRef = useRef(false);
  const payingRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  // Only the newest waivers load may fill the Waivers box (web parity:
  // WaiverConnectionPanel's latestLoad), so a slow earlier reply can't land last.
  const waiversRequestRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const finishWithResult = useCallback((next: BookingCheckInResult) => {
    if (!mountedRef.current) return;
    setReview(null);
    setReviewDetail(null);
    setWaivers(null);
    setResult(next);
    setPhase("result");
  }, []);

  const handleScan = useCallback(
    async (decoded: string, from: CheckInOrigin = "scan") => {
      if (processingRef.current) return;
      processingRef.current = true;
      setOrigin(from);
      setPhase("processing");

      try {
        const { referenceNumber, bookingId } = parseBookingQr(decoded);
        if (!referenceNumber && bookingId == null) {
          finishWithResult({
            tone: "error",
            title: "Invalid QR Code",
            message:
              "This code isn't a valid ZapZone booking. Please scan the QR code on the customer's booking.",
            booking: null,
            actionLabel: "Scan Again",
          });
          return;
        }

        const token = getToken();
        const user = getCurrentUser();
        if (!token) {
          finishWithResult({
            tone: "error",
            title: "Session Expired",
            message: "Your session has expired. Please sign in again.",
            booking: null,
            actionLabel: "Try Again",
          });
          return;
        }

        abortRef.current = new AbortController();
        const { signal } = abortRef.current;

        let booking: ScanBooking | null = null;
        // An id-only scan already fetched the full detail — reused below.
        let scannedDetail: BookingDetail | null = null;
        try {
          // Prefer the reference number (like the web); fall back to the id.
          if (referenceNumber) {
            booking = await fetchBookingByReference({
              token,
              referenceNumber,
              userId: user?.id,
              signal,
            });
          } else if (bookingId != null) {
            scannedDetail = await fetchBookingDetail(token, bookingId, signal);
            booking = scannedDetail ? scanBookingFromDetail(scannedDetail) : null;
          }
        } catch (err) {
          if (signal.aborted) return;
          const apiErr = err instanceof ApiError ? err : null;
          if (apiErr?.status === 404) {
            booking = null;
          } else {
            finishWithResult({
              tone: "error",
              title: "Something Went Wrong",
              message:
                apiErr?.message ??
                "Unable to verify the booking. Check your connection and try again.",
              booking: null,
              actionLabel: "Try Again",
            });
            return;
          }
        }

        if (!mountedRef.current) return;

        if (!booking) {
          finishWithResult({
            tone: "error",
            title: "Booking Not Found",
            message: `No matching booking was found for this QR code${
              referenceNumber ? ` (“${referenceNumber}”)` : ""
            }.`,
            booking: null,
            actionLabel: "Scan Again",
          });
          return;
        }

        const blocked = gateStatus(booking.status);
        if (blocked) {
          finishWithResult({ ...blocked, booking, actionLabel: "Scan Next" });
          return;
        }

        // Eligible → load the full detail + connected waivers for the verify
        // surface (both best-effort), then hand off to the review screen.
        setResult(null);

        // Outdates any re-read still on its way for the booking reviewed before.
        waiversRequestRef.current++;
        // Independent of each other, so they load together.
        const [detail, entityWaivers] = await Promise.all([
          scannedDetail ??
            fetchBookingDetail(token, booking.id, signal).catch(
              (): BookingDetail | null => null, // fall back to the summary-only review
            ),
          fetchEntityWaivers(token, "booking", booking.id, signal).catch(
            (): EntityWaivers | null => null,
          ),
        ]);
        if (signal.aborted) return;

        if (!mountedRef.current) return;
        setReviewDetail(detail);
        setWaivers(entityWaivers);
        setReview(booking);
        setPhase("review");
      } finally {
        processingRef.current = false;
      }
    },
    [finishWithResult],
  );

  const confirm = useCallback(async () => {
    if (!review || busy) return;
    setBusy(true);
    try {
      const token = getToken();
      const user = getCurrentUser();
      if (!token) {
        finishWithResult({
          tone: "error",
          title: "Session Expired",
          message: "Your session has expired. Please sign in again.",
          booking: review,
          actionLabel: "Try Again",
        });
        return;
      }

      await checkInBooking(token, review.referenceNumber, user?.id);
      finishWithResult({
        tone: "success",
        title: "Check-In Successful",
        message: "Check-in successful! The booking has been marked as used.",
        booking: { ...review, status: "checked-in" },
        actionLabel: "Scan Next",
      });
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      finishWithResult({
        tone: "error",
        title: "Check-In Failed",
        message:
          apiErr?.message ??
          "Unable to check in the booking. Check your connection and try again.",
        booking: review,
        actionLabel: "Try Again",
      });
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [review, busy, finishWithResult]);

  // Re-read the reviewed booking so its Amount Paid / Payment Status are the
  // server's. Resolves false when the read failed.
  const refreshReviewed = useCallback(async (token: string, bookingId: number) => {
    try {
      const detail = await fetchBookingDetail(token, bookingId);
      if (mountedRef.current) {
        setReviewDetail(detail);
        setReview((prev) =>
          prev
            ? {
                ...prev,
                amountPaid: detail.amountPaid,
                paymentStatus: detail.paymentStatus,
              }
            : prev,
        );
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  // Record an in-store payment against the reviewed booking through the shared
  // recording guard (spec 005), then refresh the detail so the new Amount Paid /
  // Payment Status show immediately — or, when the payment was not recorded or
  // not confirmed, so staff can see where the booking stands.
  const addPayment = useCallback(
    async (amount: number, receipt: string): Promise<AddPaymentResult> => {
      const notRecorded: AddPaymentResult = { kind: "notRecorded" };
      // Synchronous: a second tap never starts a second recording.
      if (!reviewDetail || payingRef.current) return notRecorded;
      if (!(amount > 0)) {
        Alert.alert("Invalid amount", "Enter a payment amount greater than 0.");
        return notRecorded;
      }
      const receiptCheck = checkReceiptNumber(receipt);
      if (!receiptCheck.ok) {
        Alert.alert("Receipt Number too long", receiptNumberError(receipt) ?? "");
        return notRecorded;
      }
      const token = getToken();
      if (!token) {
        Alert.alert("Session expired", "Please sign in again to add a payment.");
        return notRecorded;
      }

      const bookingId = reviewDetail.id;
      const { locationId, customerId } = reviewDetail;
      payingRef.current = true;
      try {
        const key = recordKey("booking", bookingId);
        const earlier = key ? unconfirmedRecordingFor(token, key) : null;
        if (earlier && !(await confirmDespiteUnconfirmed("booking", money(earlier.amount)))) {
          return notRecorded;
        }

        if (mountedRef.current) setPaying(true);
        const outcome = await recordPaymentGuarded({
          token,
          payableType: "booking",
          payableId: bookingId,
          amount,
          receipt: receiptCheck.value,
          acknowledgedUnconfirmed: earlier !== null,
          send: () =>
            recordBookingPayment(token, {
              bookingId,
              amount,
              locationId,
              customerId,
              externalReference: receiptCheck.value,
            }),
        });

        if (outcome.kind === "stale") return notRecorded;
        if (outcome.kind === "blocked") {
          const n = blockedNotice("booking");
          Alert.alert(n.title, n.message);
          return notRecorded;
        }
        if (outcome.kind === "needsAcknowledgement") {
          Alert.alert(
            "Earlier payment unconfirmed",
            "An earlier payment on this booking could not be confirmed. Verify its payments, then submit again.",
          );
          return notRecorded;
        }

        const refreshed = await refreshReviewed(token, bookingId);
        if (outcome.kind !== "recorded") {
          const n = recordingNotice(outcome, "booking")!;
          Alert.alert(n.title, n.message);
          return notRecorded;
        }
        // The payment is already saved, so a failed re-read must not report a
        // failure — that invites a second, duplicate payment from the sheet.
        if (!refreshed) {
          Alert.alert(
            "Payment recorded",
            "The payment was saved, but the updated balance couldn't be loaded. Reopen the booking to see it.",
          );
        }
        return {
          kind: "recorded",
          matchedExisting: outcome.matchedExisting,
          note: recordedNote(outcome),
        };
      } finally {
        payingRef.current = false;
        if (mountedRef.current) setPaying(false);
      }
    },
    [reviewDetail, refreshReviewed],
  );

  // Check a connected waiver's participant in, then refresh the waivers list so
  // the "Checked In" badge updates. Resolves true once the check-in itself saved.
  const checkInWaiver = useCallback(
    async (waiverId: number | "all"): Promise<boolean> => {
      if (!reviewDetail || checkingWaiverId != null) return false;
      setCheckingWaiverId(waiverId);
      let saved = false;
      try {
        const token = getToken();
        if (!token) {
          Alert.alert("Session expired", "Please sign in again.");
          return false;
        }
        if (waiverId === "all") {
          await checkInAllWaiversApi(token, "booking", reviewDetail.id);
        } else {
          await checkInWaiverApi(token, waiverId);
        }
        saved = true;
        const requestId = ++waiversRequestRef.current;
        const refreshed = await fetchEntityWaivers(
          token,
          "booking",
          reviewDetail.id,
        );
        if (mountedRef.current && requestId === waiversRequestRef.current) {
          setWaivers(refreshed);
        }
      } catch (err) {
        const apiErr = err instanceof ApiError ? err : null;
        Alert.alert(
          "Check-in failed",
          apiErr?.message ??
            (waiverId === "all"
              ? "Unable to check in these waivers. Check your connection and try again."
              : "Unable to check in this waiver. Check your connection and try again."),
        );
      } finally {
        if (mountedRef.current) setCheckingWaiverId(null);
      }
      return saved;
    },
    [reviewDetail, checkingWaiverId],
  );

  const retryWaivers = useCallback(async () => {
    const bookingId = review?.id;
    const token = getToken();
    if (bookingId == null || !token) return;
    const requestId = ++waiversRequestRef.current;
    try {
      const refreshed = await fetchEntityWaivers(token, "booking", bookingId);
      if (mountedRef.current && requestId === waiversRequestRef.current) {
        setWaivers(refreshed);
      }
    } catch {
      // still unknown, and the Waivers box keeps saying so
    }
  }, [review]);

  /**
   * Leave whatever booking is on screen. Where that lands depends on how the
   * booking was opened: back to the viewfinder for a scan, back to the landing
   * state for one opened from a list — closing a list row must never leave the
   * camera running.
   */
  const clearReview = useCallback(() => {
    // a waivers read still on its way belongs to the booking being left
    waiversRequestRef.current++;
    setReview(null);
    setReviewDetail(null);
    setWaivers(null);
    setResult(null);
    setPhase(origin === "manual" ? "idle" : "scanning");
  }, [origin]);

  // Deny → decline the check-in and go back where this booking came from.
  const deny = useCallback(() => clearReview(), [clearReview]);
  const cancelReview = useCallback(() => clearReview(), [clearReview]);
  const reset = useCallback(() => clearReview(), [clearReview]);

  /** Turn the camera on (web "Start Camera"). */
  const startScanning = useCallback(() => {
    setReview(null);
    setReviewDetail(null);
    setWaivers(null);
    setResult(null);
    // Explicit: this is a scan, whatever opened the previous booking.
    setOrigin("scan");
    setPhase("scanning");
  }, []);

  /** Turn the camera off, back to the landing state (web "Stop Camera"). */
  const stopScanning = useCallback(() => {
    setReview(null);
    setReviewDetail(null);
    setWaivers(null);
    setResult(null);
    setOrigin("scan");
    setPhase("idle");
  }, []);

  return {
    phase,
    origin,
    startScanning,
    stopScanning,
    review,
    reviewDetail,
    waivers,
    // the review only opens once its waiver lookup has settled, so a missing answer there is a failure
    waiversFailed: phase === "review" && review != null && waivers == null,
    retryWaivers,
    result,
    busy,
    paying,
    checkingWaiverId,
    handleScan,
    confirm,
    addPayment,
    checkInWaiver,
    checkInAllWaivers: () => checkInWaiver("all"),
    deny,
    cancelReview,
    reset,
  };
}
