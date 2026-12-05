// Turn a pasted buyer message into order fields. Rules first; the optional AI route only
// helps with messy text. A person always checks the fields before the engine runs.

export interface Parsed { qty?: number; deadline?: string; customer?: string; notes: string[] }

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

export function parseRules(text: string, today: string): Parsed {
  const notes: string[] = [];
  const t = text.replace(/,(?=\d{3}\b)/g, "");
  let qty: number | undefined;
  const q = t.match(/(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?\s*(?:units|pcs|pieces|sets|kits|hampers|gift ?sets|nos|boxes)?/i);
  const qm = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(k|thousand)?\s*(units|pcs|pieces|sets|kits|hampers|gift ?sets|nos|boxes)/gi)];
  const pick = qm[0] ?? q;
  if (pick) {
    let v = parseFloat(pick[1]);
    if (/k|thousand/i.test(pick[2] ?? "")) v *= 1000;
    if (/lakh/i.test(pick[2] ?? "")) v *= 100000;
    if (v >= 10) { qty = Math.round(v); notes.push(`Quantity read as ${qty}`); }
  }
  let deadline: string | undefined;
  const year0 = +today.slice(0, 4);
  const mon = (w: string) => MONTHS[w.slice(0, 3).toLowerCase()] && (w.length <= 4 || /^(january|february|march|april|june|july|august|september|october|november|december)$/i.test(w));
  const d1 = [...t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s*)?([a-z]{3,9})\.?\s*(\d{4})?/gi)].find((m) => mon(m[2]) && +m[1] >= 1 && +m[1] <= 31);
  const d2 = [...t.matchAll(/\b([a-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?\b,?\s*(\d{4})?/gi)].find((m) => mon(m[1]) && +m[2] >= 1 && +m[2] <= 31);
  const d3 = t.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  const build = (day: number, mon: number, yr?: number) => {
    let y = yr ?? year0;
    if (y < 100) y += 2000;
    let iso = `${y}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!yr && iso < today) iso = `${y + 1}${iso.slice(4)}`;
    return iso;
  };
  if (d3) deadline = build(+d3[1], +d3[2], +d3[3]);
  else if (d1) deadline = build(+d1[1], MONTHS[d1[2].slice(0, 3).toLowerCase()], d1[3] ? +d1[3] : undefined);
  else if (d2) deadline = build(+d2[2], MONTHS[d2[1].slice(0, 3).toLowerCase()], d2[3] ? +d2[3] : undefined);
  if (deadline) notes.push(`Deadline read as ${deadline}`);
  const c = t.match(/(?:\s-\s*|from\s+|regards,?\s*|thanks,?\s*)([A-Z][^\n]{1,60})\s*$/);
  const customer = c ? c[1].trim() : undefined;
  if (!qty) notes.push("No quantity found: please enter it");
  if (!deadline) notes.push("No date found: please enter it");
  return { qty, deadline, customer, notes };
}
