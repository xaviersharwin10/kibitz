"use client";
import { config } from "@/lib/config";

const STEPS = [
  { n: "1", title: "Watch", text: "World-class chess, move by move." },
  { n: "2", title: "Call it", text: "Drag a piece or tap the move you expect." },
  { n: "3", title: "Win the pool", text: "Right call? Split the pot with everyone who saw it." },
];

/** First-visit welcome: what this is, in five seconds, without pushing the board off screen. */
export function Intro({ onClose }: { onClose: () => void }) {
  return (
    <section className="glass fade-up relative overflow-hidden rounded-2xl px-4 py-3 sm:px-5">
      <div className="pointer-events-none absolute -right-6 -top-12 select-none font-display text-[200px] leading-none text-white/[0.03]">♞</div>
      <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 rounded-full px-2 text-white/40 hover:bg-white/10 hover:text-white">✕</button>
      <div className="relative flex flex-col gap-3 pr-6 lg:flex-row lg:items-center lg:gap-5">
        <div className="lg:max-w-md">
          <h1 className="font-display text-[19px] font-bold leading-[1.1] text-white sm:text-[26px]">
            Everyone who loves chess <span className="italic text-gold-gradient">calls the next move.</span>
          </h1>
          <p className="mt-1 text-xs text-white/55">Now prove it. Free to play; bet {config.real ? "real GNOT on live games" : "testnet GNOT"} if you dare.</p>
        </div>
        <ol className="grid flex-1 grid-cols-3 gap-2">
          {STEPS.map((s) => (
            <li key={s.n} className="flex items-center gap-1.5 rounded-xl bg-black/25 px-2 py-1.5 ring-1 ring-white/5 sm:flex-row sm:items-center sm:gap-2 sm:px-2.5 sm:py-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gold text-[11px] font-black text-black sm:h-6 sm:w-6 sm:text-xs">{s.n}</span>
              <div>
                <div className="whitespace-nowrap text-[11px] font-semibold leading-tight text-white sm:text-sm">{s.title}</div>
                <p className="hidden text-xs text-white/50 sm:block">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
