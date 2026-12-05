// The tiny message grammar hub coordinators use. Case-insensitive; extra spaces are fine.
//
//   LOG <ref> <hub> s<stage> done <n> rej <n> [present <n>] [mat <n>]
//   ACCEPT <ref>
//   DECLINE <ref> <reason…>
//   YES | NO | HELP
//
// <ref> is the short order reference shown on the order page (first 6 characters of its id).
import type { HubCode } from "@/contracts";

export type Command =
  | { kind: "log"; ref: string; hubCode: HubCode; stageIndex: number; done: number; rejected: number; present: number | null; materialUsable: number }
  | { kind: "accept"; ref: string }
  | { kind: "decline"; ref: string; reason: string }
  | { kind: "yes" } | { kind: "no" } | { kind: "help" };

export const HELP_TEXT = [
  "GAVREN commands:",
  "LOG <ref> <hub> s1 done 40 rej 2 present 6",
  "ACCEPT <ref>",
  "DECLINE <ref> <reason>",
  "Then reply YES to confirm or NO to cancel.",
].join("\n");

const INT = /^\d{1,6}$/;

export function parseCommand(text: string): Command | { kind: "error"; message: string } {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return { kind: "help" };
  const words = t.split(" ");
  const head = words[0].toUpperCase();
  if (words.length === 1 && ["YES", "Y", "OK"].includes(head)) return { kind: "yes" };
  if (words.length === 1 && ["NO", "N", "CANCEL"].includes(head)) return { kind: "no" };
  if (head === "HELP" || head === "?") return { kind: "help" };
  if (head === "ACCEPT") {
    if (words.length !== 2) return { kind: "error", message: "Use: ACCEPT <ref>" };
    return { kind: "accept", ref: words[1].toLowerCase() };
  }
  if (head === "DECLINE") {
    const reason = words.slice(2).join(" ").trim();
    if (words.length < 3 || !reason) return { kind: "error", message: "A decline needs a reason. Use: DECLINE <ref> <reason>" };
    if (reason.length > 300) return { kind: "error", message: "Keep the reason under 300 characters." };
    return { kind: "decline", ref: words[1].toLowerCase(), reason };
  }
  if (head === "LOG") {
    if (words.length < 4) return { kind: "error", message: "Use: LOG <ref> <hub> s1 done 40 rej 2" };
    const ref = words[1].toLowerCase();
    const hub = words[2].toUpperCase();
    if (hub !== "A" && hub !== "B" && hub !== "C") return { kind: "error", message: "Hub must be A, B or C." };
    const sm = /^s(\d{1,2})$/i.exec(words[3]);
    if (!sm || +sm[1] < 1 || +sm[1] > 10) return { kind: "error", message: "Stage must look like s1, s2 …" };
    const fields: Record<string, number> = {};
    const alias: Record<string, string> = { done: "done", rej: "rej", rejected: "rej", present: "present", p: "present", mat: "mat", material: "mat" };
    for (let i = 4; i < words.length; i += 2) {
      const k = alias[words[i].toLowerCase()];
      const v = words[i + 1];
      if (!k || v === undefined || !INT.test(v)) return { kind: "error", message: `Could not read "${words.slice(i, i + 2).join(" ")}". Use: done 40 rej 2 present 6` };
      if (k in fields) return { kind: "error", message: `"${words[i]}" appears twice.` };
      fields[k] = +v;
    }
    if (fields.done === undefined) return { kind: "error", message: "Say how many were done, e.g. done 40." };
    const rejected = fields.rej ?? 0;
    if (rejected > fields.done) return { kind: "error", message: "Rejected cannot be more than done." };
    return { kind: "log", ref, hubCode: hub, stageIndex: +sm[1] - 1, done: fields.done, rejected, present: fields.present ?? null, materialUsable: fields.mat ?? 0 };
  }
  return { kind: "error", message: "Sorry, I did not understand." };
}
