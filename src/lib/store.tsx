"use client";
// Application state now lives in the database (see src/server/core). This provider is kept so the
// root layout keeps working; it holds no data and nothing is stored in the browser.
import type { ReactNode } from "react";
import { clone } from "@/engine/scenario";

export function AppProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** Read and write a value inside the input by dotted path, e.g. "hubs.1.stages.0.artisans". */
export function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o == null ? o : (o as Record<string, unknown>)[k]), obj);
}
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const c = clone(obj) as Record<string, unknown>;
  const keys = path.split(".");
  let o: Record<string, unknown> = c;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]] as Record<string, unknown>;
  o[keys[keys.length - 1]] = value;
  return c as T;
}
