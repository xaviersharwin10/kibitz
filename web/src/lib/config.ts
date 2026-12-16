// Network settings. Defaults point at the Kibitz realm on Gno.land testnet
// onyx-1; override with NEXT_PUBLIC_* env vars for a local gnodev.
// Reads fail over through these nodes: Onyx's official RPC has outages while
// the chain itself is fine. NEXT_PUBLIC_KIBITZ_RPCS (comma-separated)
// overrides the list; NEXT_PUBLIC_KIBITZ_RPC pins a single node.
const ONYX_RPCS = [
  "https://onyx.rpc.onbloc.xyz", // Onbloc (Adena's team)
  "https://rpc.onyx.testnets.gno.land",
  "https://rpc.apollo-validator.eu/gnoland-onyx", // Apollo Validator
  "https://gno.rpc.testnet.cumulo.me", // Cumulo
];
const rpcs = (process.env.NEXT_PUBLIC_KIBITZ_RPCS ?? process.env.NEXT_PUBLIC_KIBITZ_RPC ?? ONYX_RPCS.join(","))
  .split(",").map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean);

export const config = {
  rpcs,
  rpc: rpcs[0], // the network URL handed to Adena
  chainId: process.env.NEXT_PUBLIC_KIBITZ_CHAIN_ID ?? "onyx-1",
  chainName: process.env.NEXT_PUBLIC_KIBITZ_CHAIN_NAME ?? "Gno.land Onyx testnet",
  realm:
    process.env.NEXT_PUBLIC_KIBITZ_REALM ??
    "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz/v5", // v5: empty markets not stored, settled ones pruned
  gnoweb: process.env.NEXT_PUBLIC_KIBITZ_GNOWEB ?? "https://onyx.testnets.gno.land",
  faucet: "https://faucet.gno.land",
};

export const realmWebPath = (sub = "") =>
  `${config.gnoweb}/${config.realm.replace(/^gno\.land\//, "")}${sub ? ":" + sub : ""}`;
