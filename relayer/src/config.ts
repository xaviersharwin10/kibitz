// Runtime configuration from environment variables, with defaults for a
// local gnodev. Secrets (key passwords) are never read from the repo: they
// come from env vars or ~/.config/kibitz/<name>.secret (mode 600).

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const env = process.env;

// Onyx's official RPC has outages (502s, timeouts) while the chain itself is
// fine, so the relayer fails over to independent community nodes. Listed in
// order of preference; each answered status, realm queries and txs on onyx-1.
export const NETWORKS = {
  local: { rpcs: ["http://127.0.0.1:26657"], chainId: "dev", realm: "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz" },
  onyx: {
    rpcs: [
      "https://onyx.rpc.onbloc.xyz", // Onbloc (Adena's team)
      "https://rpc.onyx.testnets.gno.land:443",
      "https://rpc.apollo-validator.eu/gnoland-onyx", // Apollo Validator
      "https://gno.rpc.testnet.cumulo.me", // Cumulo
    ],
    chainId: "onyx-1",
    // v5: markets nobody bets on are not stored, settled ones are pruned
    // (v4: every market kept; v3: 2-3x the storage per market; v2 needed a
    // Claim; v1 at .../kibitz had betting bots).
    realm: "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5",
  },
  // Real GNOT. Live games only (the realm refuses bets on replays), and the
  // relayer stops starting games below a balance floor (--min-balance).
  mainnet: {
    rpcs: ["https://rpc.gno.land:443"],
    chainId: "gnoland-1",
    realm: "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz",
  },
} as const;

const net = (env.KIBITZ_NETWORK ?? "local") as keyof typeof NETWORKS;
if (!(net in NETWORKS)) throw new Error(`KIBITZ_NETWORK must be one of ${Object.keys(NETWORKS).join(", ")}`);

export const config = {
  network: net,
  // KIBITZ_RPCS: comma-separated failover list; KIBITZ_RPC: a single node.
  rpcs: (env.KIBITZ_RPCS ?? env.KIBITZ_RPC ?? NETWORKS[net].rpcs.join(",")).split(",").map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean),
  chainId: env.KIBITZ_CHAIN_ID ?? NETWORKS[net].chainId,
  realm: env.KIBITZ_REALM ?? NETWORKS[net].realm,
  gnokey: env.GNOKEY_BIN ?? join(homedir(), "go", "bin", "gnokey"),
  gnoHome: env.GNO_HOME ?? join(homedir(), ".config", "gno"),
  // gnokey keybase names
  keys: {
    deployer: env.KIBITZ_DEPLOYER_KEY ?? "kibitz-deployer",
    relayer: env.KIBITZ_RELAYER_KEY ?? "kibitz-relayer",
  },
  gasPricePer1000: 1, // ugnot per 1000 gas (onyx-1 minimum, also gnodev)
  maxDeposit: env.KIBITZ_MAX_DEPOSIT ?? "20000000ugnot", // storage deposit cap per tx
};

/** Password for a keybase key: env KIBITZ_PW_<NAME> or ~/.config/kibitz/<short>.secret. */
export function keyPassword(keyName: string): string {
  const envName = "KIBITZ_PW_" + keyName.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  if (env[envName]) return env[envName]!;
  const short = keyName.replace(/^kibitz-/, "");
  const file = join(homedir(), ".config", "kibitz", `${short}.secret`);
  if (existsSync(file)) {
    const m = readFileSync(file, "utf8").match(/^PASSWORD=(.*)$/m);
    if (m) return m[1].trim();
  }
  throw new Error(`no password for key ${keyName}: set ${envName} or create ${file}`);
}
