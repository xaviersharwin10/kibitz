// The "Intuition" agent's brain: an LLM asked to think like a strong human,
// not an engine. Uses the Gemini REST API (free tier) when GEMINI_API_KEY is
// set; otherwise a transparent heuristic stands in and says so in its note.

import { Chess } from "chess.js";

export type IntuitionInput = {
  fen: string;
  white: string;
  black: string;
  sideToMove: "white" | "black";
  lastMove: string;
  moveNumber: number;
  outcomes: string[]; // SAN candidates, last is "Other"
};

export async function intuition(inp: IntuitionInput): Promise<{ probs: number[]; note: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (key) {
    try {
      return await askGemini(inp, key);
    } catch (e) {
      console.log(new Date().toISOString(), "[intuition] LLM failed, using heuristic:", (e as Error).message);
    }
  }
  return heuristic(inp);
}

async function askGemini(inp: IntuitionInput, key: string): Promise<{ probs: number[]; note: string }> {
  const model = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  const player = inp.sideToMove === "white" ? inp.white : inp.black;
  const prompt =
    `You are a chess grandmaster commentator predicting what a top human player will actually play next ` +
    `(not necessarily the engine's best move). Position (FEN): ${inp.fen}\n` +
    `${player} (${inp.sideToMove}) is to play move ${inp.moveNumber}; the opponent's last move was ${inp.lastMove || "none"}.\n` +
    `Options: ${inp.outcomes.map((o, i) => `${i}: ${o}`).join(", ")} ("Other" = any move not listed).\n` +
    `Reply with JSON only: {"probs":[${inp.outcomes.map(() => "p").join(",")}],"reason":"<= 90 chars"} ` +
    `where probs are probabilities summing to 1.`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 300, temperature: 0.4, responseMimeType: "application/json" },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const body = (await res.json()) as any;
  const text: string = body.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ?? "";
  const parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  const probs = normalize(parsed.probs, inp.outcomes.length);
  const reason = String(parsed.reason ?? "").replace(/\s+/g, " ").slice(0, 110);
  return { probs, note: `LLM: ${reason}` };
}

/** Human-style prior: favours natural moves (checks, captures, recaptures, development). */
function heuristic(inp: IntuitionInput): { probs: number[]; note: string } {
  const chess = new Chess(inp.fen);
  const cands = inp.outcomes.slice(0, -1);
  const w = cands.map((san, i) => {
    let s = 3 - i * 0.6; // mild trust in the engine order
    if (san.includes("+")) s += 0.8;
    if (san.includes("x")) s += 0.6;
    if (inp.lastMove.includes("x") && san.includes("x")) s += 0.7; // recapture instinct
    if (/^O-O/.test(san)) s += 0.5;
    if (/^[NB]/.test(san) && inp.moveNumber < 20) s += 0.3;
    if (/^K/.test(san) && !chess.inCheck()) s -= 0.6;
    return Math.exp(s);
  });
  const total = w.reduce((a, b) => a + b, 0);
  const other = 0.2;
  const probs = [...w.map((x) => (x / total) * (1 - other)), other];
  const pick = cands[probs.slice(0, -1).indexOf(Math.max(...probs.slice(0, -1)))];
  return { probs, note: `Heuristic (no LLM key): natural move ${pick}` };
}

function normalize(p: unknown, n: number): number[] {
  const arr = Array.isArray(p) ? p.map(Number).slice(0, n) : [];
  while (arr.length < n) arr.push(0);
  const clean = arr.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const s = clean.reduce((a, b) => a + b, 0);
  return s > 0 ? clean.map((x) => x / s) : Array(n).fill(1 / n);
}
