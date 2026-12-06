import type { Metadata } from "next";
import { ClientOnly } from "@/components/ClientOnly";

export const metadata: Metadata = { title: "New delivery challan · Poojary Prefab" };

// ?project=<id>&item=<id> are read on the client (useSearchParams).
export default function Page() {
  return <ClientOnly screen="challanNew" />;
}
