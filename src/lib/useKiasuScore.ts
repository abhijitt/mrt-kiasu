"use client";

import { useCallback, useSyncExternalStore } from "react";
import { addJourney, EMPTY_SCORE, type KiasuScore } from "./kiasu-score";

const KEY = "mrt-kiasu:score";

/**
 * The kiasu score, shared by every component that reads it.
 *
 * Same store pattern as the settings: one snapshot, cached, so a change in
 * one place is seen everywhere without each caller keeping a private copy.
 */
let snapshot: KiasuScore | null = null;
const listeners = new Set<() => void>();

function read(): KiasuScore {
  if (typeof window === "undefined") return EMPTY_SCORE;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return EMPTY_SCORE;
    return { ...EMPTY_SCORE, ...(JSON.parse(raw) as Partial<KiasuScore>) };
  } catch {
    return EMPTY_SCORE;
  }
}

function getSnapshot(): KiasuScore {
  if (snapshot === null) snapshot = read();
  return snapshot;
}

function getServerSnapshot(): KiasuScore {
  return EMPTY_SCORE;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(next: KiasuScore): void {
  snapshot = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private browsing or blocked storage. The score is a nicety, not a
    // feature anything depends on.
  }
  for (const l of listeners) l();
}

const COUNTED_KEY = "mrt-kiasu:score-counted";

/**
 * Claims a route for counting, once per browser session.
 *
 * Returns false when this route was already counted, so the same trip is not
 * counted again by a reload, by going back to it, or by React running the
 * effect twice in development. It is per session rather than forever, because
 * planning the same commute again tomorrow is a new trip. If session storage
 * is unavailable, an in-memory set does the same job for this page's life.
 */
const countedInMemory = new Set<string>();

function claimRoute(routeKey: string): boolean {
  if (countedInMemory.has(routeKey)) return false;
  try {
    const raw = window.sessionStorage.getItem(COUNTED_KEY);
    const counted: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (counted.includes(routeKey)) {
      countedInMemory.add(routeKey);
      return false;
    }
    counted.push(routeKey);
    window.sessionStorage.setItem(COUNTED_KEY, JSON.stringify(counted));
  } catch {
    // Blocked or corrupt storage: fall back to the in-memory set alone.
  }
  countedInMemory.add(routeKey);
  return true;
}

export function useKiasuScore() {
  const score = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  /**
   * Counts one planned trip, made of the walking saved on each of its legs.
   * `routeKey` identifies the trip, so seeing it again does not count twice.
   */
  const record = useCallback((routeKey: string, legSeconds: readonly number[]) => {
    const today = new Date().toISOString().slice(0, 10);
    const next = addJourney(getSnapshot(), legSeconds, today);
    // addJourney returns the same object when it rejects the input, so a
    // rejected figure writes nothing, notifies nobody, and does not use up
    // the route's one count.
    if (next === getSnapshot()) return;
    if (!claimRoute(routeKey)) return;
    commit(next);
  }, []);

  const reset = useCallback(() => {
    // A reset starts the count over, so routes already seen this session may
    // be counted again rather than silently ignored.
    countedInMemory.clear();
    try {
      window.sessionStorage.removeItem(COUNTED_KEY);
    } catch {
      // Nothing stored to clear.
    }
    commit(EMPTY_SCORE);
  }, []);

  return { score, record, reset };
}
