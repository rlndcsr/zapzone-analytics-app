import { useCallback, useEffect, useRef, useState } from "react";

import { toggleHiddenCard } from "../analytics/accountingCards";
import { getToken } from "../session";
import {
  fetchAccountingCardPreferences,
  saveAccountingCardPreferences,
} from "../../services/analyticsService";

const SAVE_FAILED = "Your card choices could not be saved. Please try again.";

export type AccountingCardPreferences = {
  hidden: string[];
  /** The first load answered (or failed) — until then the cards show a placeholder. */
  ready: boolean;
  /** The server's list is known; Manage Cards reloads it first when it isn't. */
  loaded: boolean;
  toggle: (key: string) => void;
  showAll: () => void;
  reload: () => Promise<boolean>;
};

/**
 * The accounting summary's hidden cards, kept per user on the server (Backend 84e1e19
 * `user_preferences`), so the app and the web show the same cards. Port of the web's
 * `useCardPreferences`: a change shows at once and saves in the background, saves run one at a
 * time with the latest choice winning, and a failed save puts back the last list the server
 * confirmed and reports it through `onError`.
 */
export function useAccountingCardPreferences(
  onError: (message: string) => void,
): AccountingCardPreferences {
  const [hidden, setHidden] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const hiddenRef = useRef<string[]>([]);
  const confirmedRef = useRef<string[]>([]);
  const pendingRef = useRef<string[] | null>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(false);
  const changedRef = useRef(false);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const apply = useCallback((next: string[]) => {
    hiddenRef.current = next;
    setHidden(next);
  }, []);

  const reload = useCallback(async (): Promise<boolean> => {
    const token = getToken();
    let list: string[] | null = null;
    if (token) {
      try {
        list = await fetchAccountingCardPreferences(token);
      } catch {
        list = null;
      }
    }
    if (!mountedRef.current) return false;
    setReady(true);
    if (list === null) return false;
    // A choice made while the list was loading wins over the server's older list.
    if (!changedRef.current) {
      confirmedRef.current = list;
      apply(list);
    }
    setLoaded(true);
    return true;
  }, [apply]);

  useEffect(() => {
    mountedRef.current = true;
    void reload();
    return () => {
      mountedRef.current = false;
    };
  }, [reload]);

  const persist = useCallback(
    async (next: string[]) => {
      pendingRef.current = next;
      if (savingRef.current) return;
      savingRef.current = true;
      while (pendingRef.current) {
        const target = pendingRef.current;
        pendingRef.current = null;
        try {
          const token = getToken();
          if (!token) throw new Error(SAVE_FAILED);
          confirmedRef.current = await saveAccountingCardPreferences(token, target);
        } catch (err) {
          if (!pendingRef.current && mountedRef.current) {
            apply(confirmedRef.current);
            onErrorRef.current(err instanceof Error && err.message ? err.message : SAVE_FAILED);
          }
        }
      }
      savingRef.current = false;
    },
    [apply],
  );

  const toggle = useCallback(
    (key: string) => {
      const next = toggleHiddenCard(hiddenRef.current, key);
      changedRef.current = true;
      apply(next);
      void persist(next);
    },
    [apply, persist],
  );

  const showAll = useCallback(() => {
    if (hiddenRef.current.length === 0) return;
    changedRef.current = true;
    apply([]);
    void persist([]);
  }, [apply, persist]);

  return { hidden, ready, loaded, toggle, showAll, reload };
}
