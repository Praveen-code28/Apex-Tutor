import type { Metadata } from "next";

import { BootingView } from "@/components/apex/BootingView";

export const metadata: Metadata = {
  title: "Model Booting · Apex Tutor",
};

export default function BootingPage() {
  return <BootingView />;
}
