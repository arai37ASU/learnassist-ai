// User preferences (sound, scanlines, calm mode) and the dive log, kept in localStorage.
import { useSyncExternalStore } from "react";

export interface Prefs {
  sound: boolean;
  scanlines: boolean;
  calm: boolean;
}

export interface DiveLog {
  asked: number;
  verified: number;
  quizzes: number;
  bestQuiz: string | null;
}

const PREFS_KEY = "learnassist.prefs";
const LOG_KEY = "learnassist.divelog";
const listeners = new Set<() => void>();

function read<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return fallback;
  }
}

let prefs: Prefs = read(PREFS_KEY, { sound: false, scanlines: true, calm: false });
let log: DiveLog = read(LOG_KEY, { asked: 0, verified: 0, quizzes: 0, bestQuiz: null });

function applyPrefs() {
  document.documentElement.classList.toggle("no-scanlines", !prefs.scanlines);
  document.documentElement.classList.toggle("calm", prefs.calm);
}
applyPrefs();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  prefs = { ...prefs, [key]: value };
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  applyPrefs();
  emit();
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, () => prefs);
}

export function recordActivity(update: (log: DiveLog) => Partial<DiveLog>) {
  log = { ...log, ...update(log) };
  localStorage.setItem(LOG_KEY, JSON.stringify(log));
  emit();
}

export function useDiveLog(): DiveLog {
  return useSyncExternalStore(subscribe, () => log);
}

export function getPrefs(): Prefs {
  return prefs;
}
