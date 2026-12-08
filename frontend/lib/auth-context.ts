"use client";

import { createContext, useContext } from "react";

import type { CurrentUser } from "@/lib/types";

export interface AuthState {
  token: string;
  user: CurrentUser;
  signOut: () => void;
}

export const AuthContext = createContext<AuthState | null>(null);

/** The signed-in person. Only works for components rendered inside the app shell. */
export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (value === null) throw new Error("useAuth must be used inside the signed-in app shell");
  return value;
}