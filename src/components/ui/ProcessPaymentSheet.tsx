import { Feather } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from "react-native";

import { bookingUpdateAfterPayment } from "../../lib/payments/paymentState";
import { checkReceiptNumber, receiptNumberError } from "../../lib/payments/receiptNumber";
import { recordKey, unconfirmedRecordingFor } from "../../lib/payments/recordingGuard";
import {
  addsNewPayment,
  blockedNotice,
  recordedNote,
  recordingNotice,
} from "../../lib/payments/recordingOutcome";
import { confirmDespiteUnconfirmed } from "../../lib/payments/unconfirmedPrompt";
import { getToken } from "../../lib/session";
import {
  fetchBookingDetail,
  recordBookingPayment,
  updateBooking,
} from "../../services/bookingsService";
import { recordPaymentGuarded } from "../../services/paymentsService";
import { BottomSheet } from "./BottomSheet";
import { ReceiptNumberField } from "./ReceiptNumberField";

const formatMoney = (value: number) =>
  `$${(Number.isNaN(value) ? 0 : value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

type Props = {
  visible: boolean;
  bookingId: number | null;
  referenceNumber: string | null;
  totalAmount: number;
  amountPaid: number;
  locationId: number | null;
  customerId: number | null;
  /** Booking status as last seen; the fallback when the live status can't be read. */
  status?: string | null;
  /** True while the caller is still fetching the authoritative amounts. */
  loading?: boolean;
  onClose: () => void;
  /** Payment recorded and the booking updated — refresh whatever is on screen. */
  onProcessed: () => void;
};

/**
 * "Process Payment" — the mobile port of the web admin's payment modal
 * (Bookings.tsx handleOpenPaymentModal / handleSubmitPayment): POST /api/payments
 * then PUT the booking's amount_paid (and status, unless it is checked-in or completed).
 */
export function ProcessPaymentSheet({
  visible,
  bookingId,
  referenceNumber,
  totalAmount,
  amountPaid,
  locationId,
  customerId,
  status = null,
  loading = false,
  onClose,
  onProcessed,
}: Props) {
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [receipt, setReceipt] = useState("");
  const [saving, setSaving] = useState(false);
  // Synchronous: a second tap in the same frame never starts a second recording.
  const inFlightRef = useRef(false);
  // Once staff have submitted, a refresh must not overwrite the amount they typed.
  const attemptedRef = useRef(false);

  const outstanding = Math.max(0, totalAmount - amountPaid);

  // Reset the form each time a booking is opened, like handleOpenPaymentModal.
  useEffect(() => {
    if (!visible) return;
    setNotes("");
    setReceipt("");
    setSaving(false);
    attemptedRef.current = false;
  }, [visible, bookingId]);

  // Default to the outstanding balance, floored to cents exactly as the web does.
  // Re-runs when the caller's fetch refines the amounts — until a submission,
  // after which the refreshed balance shows above but the typed amount stays.
  useEffect(() => {
    if (!visible || attemptedRef.current) return;
    setAmount((Math.floor(outstanding * 100) / 100).toFixed(2));
  }, [visible, bookingId, outstanding]);

  const handleSubmit = async () => {
    if (bookingId == null || inFlightRef.current) return;

    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0) {
      Alert.alert("Invalid amount", "Please enter a valid payment amount");
      return;
    }

    const remaining = Math.round((totalAmount - amountPaid) * 100) / 100;
    const rounded = Math.round(value * 100) / 100;
    if (rounded > remaining + 0.01) {
      Alert.alert(
        "Amount too high",
        `Payment amount cannot exceed remaining balance of ${formatMoney(remaining)}`,
      );
      return;
    }

    const receiptCheck = checkReceiptNumber(receipt);
    if (!receiptCheck.ok) {
      Alert.alert("Receipt Number too long", receiptNumberError(receipt) ?? "");
      return;
    }

    const token = getToken();
    if (!token) {
      Alert.alert("Not authenticated", "Please sign in again.");
      return;
    }

    inFlightRef.current = true;
    attemptedRef.current = true;
    try {
      // An earlier attempt on this booking that could not be confirmed may
      // already be recorded: staff must say they checked before another goes.
      const key = recordKey("booking", bookingId);
      const earlier = key ? unconfirmedRecordingFor(token, key) : null;
      if (earlier && !(await confirmDespiteUnconfirmed("booking", formatMoney(earlier.amount)))) {
        return;
      }

      setSaving(true);
      const outcome = await recordPaymentGuarded({
        token,
        payableType: "booking",
        payableId: bookingId,
        amount: value,
        receipt: receiptCheck.value,
        acknowledgedUnconfirmed: earlier !== null,
        send: () =>
          recordBookingPayment(token, {
            bookingId,
            amount: value,
            locationId,
            customerId,
            method: "in-store",
            notes,
            referenceNumber,
            externalReference: receiptCheck.value,
          }),
      });

      if (outcome.kind === "stale") return; // signed out or switched account meanwhile
      if (outcome.kind === "blocked") {
        const n = blockedNotice("booking");
        Alert.alert(n.title, n.message);
        return;
      }
      if (outcome.kind === "needsAcknowledgement") {
        // Became unconfirmed while the prompt was open: ask again on the next tap.
        Alert.alert(
          "Earlier payment unconfirmed",
          "An earlier payment on this booking could not be confirmed. Verify its payments, then submit again.",
        );
        return;
      }
      if (outcome.kind !== "recorded") {
        // Not recorded, or not confirmed: say so, keep every value, and show the
        // booking's current state so staff can check it.
        const n = recordingNotice(outcome, "booking")!;
        Alert.alert(n.title, n.message);
        onProcessed();
        return;
      }

      // Only a payment the server confirms it CREATED (201) may be added to the
      // booking's amount paid. A matching existing payment (200) added nothing:
      // adding this amount again would overstate what was paid.
      if (!addsNewPayment(outcome)) {
        const n = recordingNotice(outcome, "booking")!;
        onProcessed();
        onClose();
        Alert.alert(n.title, n.message);
        return;
      }

      await completeRecordedPayment(token, bookingId, value, recordedNote(outcome));
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  };

  /** The booking update after a confirmed new payment (unchanged from before WS5). */
  const completeRecordedPayment = async (
    token: string,
    id: number,
    value: number,
    note: string | null,
  ) => {
    try {
      // Send what was collected and let the server decide what that makes the
      // booking. The old `newAmountPaid >= totalAmount ? "paid" : "partial"`
      // was wrong twice over: no epsilon, so a fully settled booking that
      // landed a hundredth of a cent short stuck on "partial" forever; and it
      // overwrote a refunded or voided booking with an ordinary status. The
      // backend derives it with the epsilon and refuses to leave a terminal
      // state (BookingRepricer::derive), which is the only place that decision
      // can be made correctly.
      const newAmountPaid = amountPaid + value;
      const liveStatus = (
        await fetchBookingDetail(token, id).catch(() => null)
      )?.status;
      await updateBooking(
        token,
        id,
        bookingUpdateAfterPayment(newAmountPaid, liveStatus ?? status),
      );

      onProcessed();
      onClose();
      if (note) Alert.alert("Payment processed successfully!", note);
      else Alert.alert("Payment processed successfully!");
    } catch {
      // The payment is recorded — a later failure must not read as a failed
      // payment, or a retry from this sheet records it twice.
      onProcessed();
      onClose();
      Alert.alert(
        "Payment recorded",
        `The payment was saved, but the booking's payment status couldn't be updated. Refresh the booking to check it.${note ? `\n\n${note}` : ""}`,
      );
    }
  };

  const submitDisabled = saving || loading || !amount || parseFloat(amount) <= 0;

  return (
    <BottomSheet
      visible={visible}
      onClose={() => !saving && onClose()}
      title="Process Payment"
    >
      <View className="px-5 pb-6">
        <Text className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          Booking: {referenceNumber ?? `#${bookingId}`}
        </Text>

        {/* Amount summary */}
        <View className="rounded-lg bg-gray-50 dark:bg-neutral-800/50 p-4 mb-4">
          <View className="flex-row items-center justify-between py-1">
            <Text className="text-sm text-gray-600 dark:text-gray-300">
              Total Amount:
            </Text>
            <Text className="text-sm font-bold text-gray-900 dark:text-white">
              {formatMoney(totalAmount)}
            </Text>
          </View>
          <View className="flex-row items-center justify-between py-1">
            <Text className="text-sm text-gray-600 dark:text-gray-300">
              Already Paid:
            </Text>
            <Text className="text-sm font-bold text-green-600 dark:text-green-400">
              {formatMoney(amountPaid)}
            </Text>
          </View>
          <View className="mt-1 flex-row items-center justify-between border-t border-gray-200 pt-2 dark:border-neutral-700">
            <Text className="text-sm text-gray-600 dark:text-gray-300">
              Remaining Balance:
            </Text>
            <Text className="text-sm font-bold text-red-500">
              {formatMoney(outstanding)}
            </Text>
          </View>
        </View>

        {/* Amount */}
        <Text className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
          Payment Amount <Text className="text-red-500">*</Text>
        </Text>
        <View className="h-12 flex-row items-center rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4">
          <Text className="mr-2 text-sm text-gray-400">$</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            editable={!saving}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor="#9CA3AF"
            className="flex-1 text-base text-gray-900 dark:text-white"
          />
        </View>

        {/* Method — read-only "In-Store", the only option the web modal offers. */}
        <Text className="mt-4 mb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
          Payment Method <Text className="text-red-500">*</Text>
        </Text>
        <View className="rounded-lg border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800/50 px-4 py-3">
          <Text className="text-sm text-gray-700 dark:text-gray-200">
            In-Store
          </Text>
        </View>

        {/* Receipt Number — from the terminal or register receipt (web 47b70b1). */}
        <ReceiptNumberField
          value={receipt}
          onChangeText={setReceipt}
          editable={!saving}
          className="mt-4"
        />

        {/* Notes */}
        <Text className="mt-4 mb-2 text-sm font-medium text-gray-700 dark:text-gray-200">
          Notes (Optional)
        </Text>
        <View className="rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 py-3">
          <TextInput
            value={notes}
            onChangeText={setNotes}
            editable={!saving}
            placeholder="Add any notes about this payment..."
            placeholderTextColor="#9CA3AF"
            multiline
            textAlignVertical="top"
            className="min-h-[72px] text-sm text-gray-900 dark:text-white"
          />
        </View>

        <View className="flex-row justify-end gap-3 mt-5">
          <Pressable
            onPress={onClose}
            disabled={saving}
            className="h-11 items-center justify-center rounded-lg border border-gray-300 px-5 dark:border-neutral-700"
          >
            <Text className="text-sm font-semibold text-gray-700 dark:text-gray-200">
              Cancel
            </Text>
          </Pressable>
          <Pressable
            onPress={handleSubmit}
            disabled={submitDisabled}
            className={`h-11 flex-row items-center justify-center gap-2 rounded-lg bg-[#0644C7] px-5 ${
              submitDisabled ? "opacity-60" : "active:opacity-90"
            }`}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Feather name="dollar-sign" size={15} color="#FFFFFF" />
            )}
            <Text className="text-sm font-semibold text-white">
              {saving ? "Processing..." : "Process Payment"}
            </Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  );
}
