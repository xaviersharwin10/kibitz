"use client";
import { useEffect, useState } from "react";
import { config, NETWORKS, type Network } from "./config";

/** The active network, for rendering. The server always renders testnet, so
 *  this returns testnet until mount, then the real one: no hydration mismatch. */
export function useNetwork(): Network {
  const [net, setNet] = useState<Network>(NETWORKS.testnet);
  useEffect(() => {
    const t = setTimeout(() => setNet(NETWORKS[config.network]), 0);
    return () => clearTimeout(t);
  }, []);
  return net;
}
