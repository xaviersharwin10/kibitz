// Network settings. Defaults point at the Kibitz realm on Gno.land testnet
// onyx-1; override with NEXT_PUBLIC_* env vars for a local gnodev.
export const config = {
  rpc: process.env.NEXT_PUBLIC_KIBITZ_RPC ?? "https://rpc.onyx.testnets.gno.land",
  chainId: process.env.NEXT_PUBLIC_KIBITZ_CHAIN_ID ?? "onyx-1",
  chainName: process.env.NEXT_PUBLIC_KIBITZ_CHAIN_NAME ?? "Gno.land Onyx testnet",
  realm:
    process.env.NEXT_PUBLIC_KIBITZ_REALM ??
    "gno.land/r/g194pvmjj3saxcp675ucp2atq0t9ls8djsuuantz/kibitz",
  gnoweb: process.env.NEXT_PUBLIC_KIBITZ_GNOWEB ?? "https://onyx.testnets.gno.land",
  faucet: "https://faucet.gno.land",
};

export const realmWebPath = (sub = "") =>
  `${config.gnoweb}/${config.realm.replace(/^gno\.land\//, "")}${sub ? ":" + sub : ""}`;
