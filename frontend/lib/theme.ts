"use client";

import { useSyncExternalStore } from "react";

// The person's theme choice: "system" follows the operating system, the others
// force light or dark. Stored in localStorage; applied as a "dark" class on <html>
// (see globals.css and theme-script.ts, which applies it before first paint).

export type ThemeChoice = "system" | "light" | "dark";

const KEY = "governai.theme";
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function getThemeChoice(): ThemeChoice {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function prefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(choice: ThemeChoice): void {
  const dark = choice === "dark" || (choice === "system" && prefersDark());
  document.documentElement.classList.toggle("dark", dark);
}

/** Returns false if the browser refused to remember the choice (it still applies for this page view). */
export function setThemeChoice(choice: ThemeChoice): boolean {
  let saved = true;
  try {
    if (choice === "system") window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, choice);
  } catch {
    saved = false;
  }
  applyTheme(choice);
  notify();
  return saved;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = () => {
    if (getThemeChoice() === "system") applyTheme("system");
    listener();
  };
  media.addEventListener("change", onSystemChange);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", onSystemChange);
  };
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, getThemeChoice, () => "system" as ThemeChoice);
}