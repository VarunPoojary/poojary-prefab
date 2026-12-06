import type { Metadata } from "next";
import { ClientOnly } from "@/components/ClientOnly";

export const metadata: Metadata = { title: "Delivery challan · Poojary Prefab" };

// The id is read on the client (useParams); data comes from the repository in the browser.
export default function Page() {
  return <ClientOnly screen="challanEdit" />;
}
