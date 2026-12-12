import { Suspense } from "react";
import KibitzApp from "@/components/KibitzApp";

// The app is a client: it reads the realm over RPC and signs with Adena.
export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#161512]" />}>
      <KibitzApp />
    </Suspense>
  );
}
