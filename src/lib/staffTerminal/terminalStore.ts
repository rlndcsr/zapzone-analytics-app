import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

import { noteTerminalLockChange } from "../sessionEpochs";

/**
 * This device as a shared terminal — the app's version of the web's
 * utils/staffTerminal + utils/terminalLock. Set up from Employee PINs ›
 * This device; only a device set up there ever locks.
 *
 * The lock flag is persisted so closing the app while it is locked can't be
 * used to skip the PIN screen.
 */

const DEVICE_ID_KEY = "zapzone_device_id";
const TERMINAL_KEY = "zapzone_staff_terminal";
const LOCKED_KEY = "zapzone_staff_terminal_locked";

export type StoredTerminal = {
  deviceId: string;
  /** Secret the backend checks in the X-Staff-Terminal header. */
  token: string;
  label: string;
  locationId: number | null;
};

let deviceId: string | null = null;
let terminal: StoredTerminal | null = null;
let locked = false;

const listeners = new Set<() => void>();
function notify(): void {
  listeners.forEach((l) => {
    try {
      l();
    } catch {
      /* a bad listener must never wedge the lock */
    }
  });
}

function generateDeviceId(): string {
  const random = () => Math.random().toString(36).slice(2, 10);
  return `dev-${Date.now().toString(36)}-${random()}${random()}`;
}

/** Load the device id, terminal and lock flag. Called once during app hydration. */
export async function restoreStaffTerminal(): Promise<void> {
  try {
    const [storedId, rawTerminal, storedLocked] = await Promise.all([
      SecureStore.getItemAsync(DEVICE_ID_KEY),
      SecureStore.getItemAsync(TERMINAL_KEY),
      SecureStore.getItemAsync(LOCKED_KEY),
    ]);
    deviceId = storedId;
    if (!deviceId) {
      deviceId = generateDeviceId();
      void SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId).catch(() => {});
    }
    const parsed = rawTerminal ? (JSON.parse(rawTerminal) as StoredTerminal) : null;
    terminal =
      parsed?.token && parsed.deviceId === deviceId ? parsed : null;
    locked = terminal !== null && storedLocked !== null;
  } catch {
    // Secure storage unavailable — the device simply stays unenrolled.
    terminal = null;
    locked = false;
  }
  notify();
}

/** This install's stable id, sent when the device is set up as a terminal. */
export function getDeviceId(): string {
  if (!deviceId) deviceId = generateDeviceId();
  return deviceId;
}

export function getStoredTerminal(): StoredTerminal | null {
  return terminal;
}

export function getStoredTerminalToken(): string | null {
  return terminal?.token ?? null;
}

export async function setStoredTerminal(next: StoredTerminal): Promise<void> {
  terminal = next;
  locked = false;
  notify();
  try {
    await Promise.all([
      SecureStore.setItemAsync(TERMINAL_KEY, JSON.stringify(next)),
      SecureStore.deleteItemAsync(LOCKED_KEY),
    ]);
  } catch {
    // Holds for this run only.
  }
}

/** Stop using this device as a terminal (the web's clearStoredTerminal). */
export async function clearStoredTerminal(): Promise<void> {
  terminal = null;
  locked = false;
  notify();
  try {
    await Promise.all([
      SecureStore.deleteItemAsync(TERMINAL_KEY),
      SecureStore.deleteItemAsync(LOCKED_KEY),
    ]);
  } catch {
    /* ignore */
  }
}

export function isTerminalLocked(): boolean {
  return locked;
}

export function setTerminalLocked(next: boolean): void {
  if (next && !terminal) return;
  if (locked === next) return;
  // Locking ends ownership of in-flight work (spec 007, read-only counter).
  noteTerminalLockChange(locked, next);
  locked = next;
  notify();
  const write = next
    ? SecureStore.setItemAsync(LOCKED_KEY, String(Date.now()))
    : SecureStore.deleteItemAsync(LOCKED_KEY);
  write.catch(() => {});
}

// Last touch anywhere in the app — the idle clock the lock runs on.
let lastActivityAt = Date.now();

/** Record a touch. Cheap: no state change, no re-render. */
export function markTerminalActivity(): void {
  lastActivityAt = Date.now();
}

export function getLastTerminalActivity(): number {
  return lastActivityAt;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Reactive: this device's terminal record, or null when it isn't one. */
export function useStoredTerminal(): StoredTerminal | null {
  return useSyncExternalStore(subscribe, getStoredTerminal, getStoredTerminal);
}

/** Reactive: whether the PIN screen is up. */
export function useTerminalLocked(): boolean {
  return useSyncExternalStore(subscribe, isTerminalLocked, isTerminalLocked);
}
