"use client";
import { useEffect, useRef, useState } from "react";
import type { ActualState, EngineInput, EngineOutput } from "@/engine/types";
import type { SensRow } from "@/engine/sensitivity";
import type { LadderRow } from "./engine.worker";

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./engine.worker.ts", import.meta.url));
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.result);
    };
  }
  return worker;
}

function call<T>(msg: Record<string, unknown>): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...msg, id });
  });
}

export const runSimulate = (input: EngineInput, state?: ActualState) => call<EngineOutput>({ type: "simulate", input, state });
export const runLadder = (input: EngineInput, exclude: string[], state?: ActualState, todayIso?: string) => call<LadderRow[]>({ type: "ladder", input, state, exclude, todayIso });
export const runSensitivity = (input: EngineInput, state?: ActualState) => call<SensRow[]>({ type: "sensitivity", input, state });

/** Re-run whenever the input changes (debounced). Keeps the last result visible while running. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], enabled = true, delay = 150) {
  const [data, setData] = useState<T | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const my = ++ticket.current;
    setRunning(true);
    const h = setTimeout(() => {
      fn().then((d) => { if (my === ticket.current) { setData(d); setError(null); } })
        .catch((e) => { if (my === ticket.current) setError(String(e)); })
        .finally(() => { if (my === ticket.current) setRunning(false); });
    }, delay);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);
  return { data, running, error };
}
