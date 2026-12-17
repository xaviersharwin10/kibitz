// Network settings. The site serves two networks from one build:
//   testnet  Gno.land Onyx (onyx-1), free GNOT from the faucet, live games
//            and replays both open for bets. The default.
//   mainnet  Gno.land (gnoland-1), real GNOT, bets on live games only (the
//            realm refuses bets on replays).
// The choice comes from ?net=testnet|mainnet (saved), else the saved choice,
// else testnet. It is read once on load; switching reloads the page, so
// every module sees the same network. The server render always uses testnet,
// so text that names the network is shown only after mount (useNetwork).
//
// NEXT_PUBLIC_* env vars override the testnet entry (e.g. a local gnodev).
// Testnet reads fail over through these nodes: Onyx's official RPC has
// outages while the chain itself is fine.
const ONYX_RPCS = [
  "https://onyx.rpc.onbloc.xyz", // Onbloc (Adena's team)
  "https://rpc.onyx.testnets.gno.land",
  "https://rpc.apollo-validator.eu/gnoland-onyx", // Apollo Validator
  "https://gno.rpc.testnet.cumulo.me", // Cumulo
];
const list = (s: string) => s.split(",").map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean);
const env = process.env;

export type NetworkId = "testnet" | "mainnet";

export type Network = {
  id: NetworkId;
  label: string;
  rpcs: string[];
  chainId: string;
  chainName: string;
  realm: string;
  gnoweb: string;
  /** Real money: bets use mainnet GNOT. */
  real: boolean;
  /** tx-indexer GraphQL endpoint: a wallet's own bets ("My bets"). */
  indexer: string;
  /** A block before the realm's first bet: bounds indexer queries (9x faster). */
  indexerFrom: number;
  /** On-demand relayer to wake while the site is open (mainnet). Empty: always on. */
  relayerUrl: string;
};

export const NETWORKS: Record<NetworkId, Network> = {
  testnet: {
    id: "testnet",
    label: "Testnet",
    rpcs: list(env.NEXT_PUBLIC_KIBITZ_RPCS ?? env.NEXT_PUBLIC_KIBITZ_RPC ?? ONYX_RPCS.join(",")),
    chainId: env.NEXT_PUBLIC_KIBITZ_CHAIN_ID ?? "onyx-1",
    chainName: env.NEXT_PUBLIC_KIBITZ_CHAIN_NAME ?? "Gno.land Onyx testnet",
    realm: env.NEXT_PUBLIC_KIBITZ_REALM ?? "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5", // v5: empty markets not stored, settled ones pruned
    gnoweb: env.NEXT_PUBLIC_KIBITZ_GNOWEB ?? "https://onyx.testnets.gno.land",
    real: false,
    indexer: env.NEXT_PUBLIC_KIBITZ_INDEXER ?? "https://indexer.onyx.testnets.gno.land/graphql/query",
    indexerFrom: Number(env.NEXT_PUBLIC_KIBITZ_INDEXER_FROM ?? 39_000), // v5 deployed at 39,649
    relayerUrl: env.NEXT_PUBLIC_KIBITZ_RELAYER_URL ?? "",
  },
  mainnet: {
    id: "mainnet",
    label: "Mainnet",
    rpcs: ["https://rpc.gno.land"],
    chainId: "gnoland-1",
    chainName: "Gno.land",
    realm: "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz",
    gnoweb: "https://gno.land",
    real: true,
    indexer: "https://indexer.gno.land/graphql/query",
    indexerFrom: 2_300_000, // 15 Dec; the first mainnet game was created 17 Dec
    relayerUrl: "https://kibitz-relayer-mainnet.onrender.com",
  },
};

const NET_KEY = "kibitz.net";
const isNet = (v: unknown): v is NetworkId => v === "testnet" || v === "mainnet";

function pick(): NetworkId {
  if (typeof window === "undefined") return "testnet";
  try {
    const q = new URLSearchParams(window.location.search).get("net");
    if (isNet(q)) {
      localStorage.setItem(NET_KEY, q);
      return q;
    }
    const saved = localStorage.getItem(NET_KEY);
    if (isNet(saved)) return saved;
  } catch { /* no storage: default */ }
  return "testnet";
}

const net = NETWORKS[pick()];

export const config = {
  ...net,
  network: net.id,
  rpc: net.rpcs[0], // the network URL handed to Adena
  faucet: "https://faucet.gno.land",
};

/** Switch networks: saved, then a reload so every module starts over on it. */
export function switchNetwork(id: NetworkId) {
  if (id === config.network) return;
  try { localStorage.setItem(NET_KEY, id); } catch { /* ignore */ }
  const u = new URL(window.location.href);
  u.searchParams.set("net", id);
  window.location.assign(u.toString());
}

/** The realm's gnoweb page; pass the rendered network (useNetwork) in JSX. */
export const realmWebPath = (sub = "", n: Network = config) =>
  `${n.gnoweb}/${n.realm.replace(/^gno\.land\//, "")}${sub ? ":" + sub : ""}`;

/**
 * A transaction on gnoscan, which serves both onyx-1 and gnoland-1. Takes the
 * base64 hash the indexer returns, or a 64-char hex hash (converted).
 */
export function txUrl(hash: string, n: Network = config): string {
  let h = hash;
  if (/^[0-9a-f]{64}$/i.test(h)) h = btoa(String.fromCharCode(...h.match(/../g)!.map((x) => parseInt(x, 16))));
  return `https://gnoscan.io/transactions/details?txhash=${encodeURIComponent(h)}&chainId=${n.chainId}`;
}
