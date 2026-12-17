"use client";
import { switchNetwork, type NetworkId } from "@/lib/config";
import { useNetwork } from "@/lib/useNetwork";

const OPTIONS: { id: NetworkId; label: string; hint: string }[] = [
  { id: "testnet", label: "Testnet", hint: "Free testnet GNOT from the faucet. Bet on live games and replays." },
  { id: "mainnet", label: "Mainnet", hint: "Real GNOT on Gno.land. Bets on live games only; replays are watch-only." },
];

/** Testnet / Mainnet toggle. Switching reloads the app on the other network. */
export default function NetworkSwitch() {
  const net = useNetwork();
  return (
    <div className="flex items-center rounded-full bg-white/5 p-0.5 text-[11px] font-bold ring-1 ring-white/10" role="radiogroup" aria-label="Network">
      {OPTIONS.map((o) => {
        const on = net.id === o.id;
        return (
          <button
            key={o.id}
            role="radio"
            aria-checked={on}
            title={o.hint}
            onClick={() => switchNetwork(o.id)}
            className={`rounded-full px-2 py-1 transition sm:px-2.5 ${
              on
                ? o.id === "mainnet"
                  ? "bg-gold text-black"
                  : "bg-white/15 text-white"
                : "text-white/45 hover:text-white/80"
            }`}
          >
            <span className="sm:hidden">{o.id === "testnet" ? "Test" : "Main"}</span><span className="max-sm:hidden">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
