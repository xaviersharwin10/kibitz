// Minimal Adena wallet bridge (window.adena, injected by the extension).
import { config } from "./config";

type AdenaResponse<T = unknown> = { status: "success" | "failure"; code?: number; type?: string; message?: string; data: T };

type Adena = {
  AddEstablish(name: string): Promise<AdenaResponse>;
  Disconnect?(): Promise<AdenaResponse>;
  GetAccount(): Promise<AdenaResponse<{ address: string; chainId: string; coins: string; status: string }>>;
  SwitchNetwork(chainId: string): Promise<AdenaResponse>;
  AddNetwork(n: { chainId: string; chainName: string; rpcUrl: string }): Promise<AdenaResponse>;
  DoContract(tx: {
    messages: { type: string; value: Record<string, unknown> }[];
    gasFee: number; gasWanted: number; memo?: string;
  }): Promise<AdenaResponse<{ hash: string; height: string }>>;
};

declare global {
  interface Window { adena?: Adena }
}

export const hasAdena = () => typeof window !== "undefined" && !!window.adena;

function ok<T>(r: AdenaResponse<T>, what: string): T {
  if (r.status !== "success") throw new Error(`${what}: ${r.message || r.type || "rejected"}`);
  return r.data;
}

// Set when the player disconnects, so a reload doesn't sign them back in
// silently; cleared by the next Connect.
const OFF_KEY = "kibitz.wallet.off";
const off = () => { try { return localStorage.getItem(OFF_KEY) === "1"; } catch { return false; } };

/** Disconnects: Adena forgets this site (where it supports that) and the app
 *  stops picking the wallet up on its own until the player connects again. */
export async function disconnect(): Promise<void> {
  try { localStorage.setItem(OFF_KEY, "1"); } catch { /* ignore */ }
  await window.adena?.Disconnect?.().catch(() => undefined);
}

/** Connects the wallet and makes sure it is on our chain. Returns the address. */
export async function connect(): Promise<string> {
  const a = window.adena;
  if (!a) throw new Error("Adena wallet not found. Install it from adena.app");
  try { localStorage.removeItem(OFF_KEY); } catch { /* ignore */ }
  await a.AddEstablish("Kibitz");
  let acc = ok(await a.GetAccount(), "GetAccount");
  if (acc.chainId !== config.chainId) {
    const sw = await a.SwitchNetwork(config.chainId);
    if (sw.status !== "success") {
      ok(await a.AddNetwork({ chainId: config.chainId, chainName: config.chainName, rpcUrl: config.rpc }), "AddNetwork");
      ok(await a.SwitchNetwork(config.chainId), "SwitchNetwork");
    }
    acc = ok(await a.GetAccount(), "GetAccount");
  }
  return acc.address;
}

/**
 * The address of a wallet that already approved this site, without any popup;
 * null if Adena is locked, not connected yet, or on another chain. Lets a
 * reload (or a remount) keep the player signed in.
 */
export async function existing(): Promise<string | null> {
  const a = window.adena;
  if (!a || off()) return null;
  const r = await a.GetAccount().catch(() => null);
  return r?.status === "success" && r.data.chainId === config.chainId ? r.data.address : null;
}

/**
 * Storage deposit ceiling per call. Without one, Adena checks the wallet
 * against the chain default (100 GNOT) and refuses with "Insufficient Fees".
 * Measured: a first-ever bet stores ~5.9 KB (0.585 GNOT at 100 ugnot/byte),
 * later bets ~2.7 KB (0.27 GNOT). The chain charges only what is used.
 */
const MAX_DEPOSIT: Record<string, number> = { Bet: 700_000, Claim: 300_000, SetName: 300_000 };

/**
 * Calls a realm function.
 * Gas price is 1 ugnot per 1000 gas, and the whole offered fee is charged,
 * so each call asks for ~2x its measured gas, not a blanket ceiling.
 */
const GAS: Record<string, number> = { Bet: 25_000_000, Claim: 25_000_000, SetName: 15_000_000 };

export async function callRealm(caller: string, func: string, args: string[], sendUgnot = 0, gasWanted = GAS[func] ?? 40_000_000) {
  const a = window.adena;
  if (!a) throw new Error("Adena wallet not found");
  const res = await a.DoContract({
    messages: [{
      type: "/vm.m_call",
      value: {
        caller, send: sendUgnot > 0 ? `${sendUgnot}ugnot` : "", pkg_path: config.realm, func, args,
        max_deposit: `${MAX_DEPOSIT[func] ?? 1_000_000}ugnot`,
      },
    }],
    gasFee: Math.ceil(gasWanted / 1000),
    gasWanted,
  });
  if (res.status !== "success") {
    const msg = String(res.message || res.type || "transaction failed");
    const k = msg.match(/kibitz: [^\n"]*/);
    throw new Error(k ? k[0] : msg.slice(0, 200));
  }
  return res.data;
}
