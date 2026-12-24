"use client";
import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
// Used when the browser blocks storage, so the switch still works for this visit.
const memory = new Map<string, string>();

function read(key: string) {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

/** An on/off choice remembered in this browser. `null` until the person has chosen. */
export function usePreference(key: string): [boolean | null, (on: boolean) => void] {
  const raw = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => read(key),
    () => null,
  );
  const set = useCallback((on: boolean) => {
    memory.set(key, String(on));
    try {
      localStorage.setItem(key, String(on));
    } catch {}
    listeners.forEach((fn) => fn());
  }, [key]);
  return [raw === null ? null : raw === "true", set];
}

const REDUCED = "(prefers-reduced-motion: reduce)";

export function useReducedMotion() {
  return useSyncExternalStore(
    (fn) => {
      const mq = window.matchMedia(REDUCED);
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}
