import type { Metadata } from "next";
import { ClientOnly } from "@/components/ClientOnly";

/** A link for a client, outside the login. Its address is a key, so it is not passed on to other sites or search engines. */
export const metadata: Metadata = { title: "Project progress · Poojary Prefab", description: "", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page() {
  return <ClientOnly screen="sharedPage" />;
}
