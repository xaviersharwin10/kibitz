// Runtime configuration from environment variables, with defaults for a
// local gnodev. Secrets (key passwords) are never read from the repo: they
// come from env vars or ~/.config/kibitz/<name>.secret (mode 600).

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const env = process.env;

export const NETWORKS = {
  local: { rpc: "http://127.0.0.1:26657", chainId: "dev" },
  onyx: { rpc: "https://rpc.onyx.testnets.gno.land:443", chainId: "onyx-1" },
} as const;

const net = (env.KIBITZ_NETWORK ?? "local") as keyof typeof NETWORKS;
if (!(net in NETWORKS)) throw new Error(`KIBITZ_NETWORK must be one of ${Object.keys(NETWORKS).join(", ")}`);

export const config = {
  network: net,
  rpc: env.KIBITZ_RPC ?? NETWORKS[net].rpc,
  chainId: env.KIBITZ_CHAIN_ID ?? NETWORKS[net].chainId,
  realm: env.KIBITZ_REALM ?? "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz",
  gnokey: env.GNOKEY_BIN ?? join(homedir(), "go", "bin", "gnokey"),
  gnoHome: env.GNO_HOME ?? join(homedir(), ".config", "gno"),
  // gnokey keybase names
  keys: {
    deployer: env.KIBITZ_DEPLOYER_KEY ?? "kibitz-deployer",
    relayer: env.KIBITZ_RELAYER_KEY ?? "kibitz-relayer",
    agentSf: env.KIBITZ_AGENT_SF_KEY ?? "kibitz-agent-sf",
    agentLlm: env.KIBITZ_AGENT_LLM_KEY ?? "kibitz-agent-llm",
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
