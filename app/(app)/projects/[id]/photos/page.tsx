import type { Metadata } from "next";
import { ClientOnly } from "@/components/ClientOnly";

export const metadata: Metadata = { title: "Project photos · Poojary Prefab" };

export default function Page() {
  return <ClientOnly screen="projectPhotos" />;
}
