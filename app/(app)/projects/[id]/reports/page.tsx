import type { Metadata } from "next";
import { ClientOnly } from "@/components/ClientOnly";

export const metadata: Metadata = { title: "Reports · Poojary Prefab" };

export default function Page() {
  return <ClientOnly screen="projectReports" />;
}
