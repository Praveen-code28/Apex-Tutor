import type { Metadata } from "next";

import { PreDiagnosticView } from "@/components/apex/PreDiagnosticView";

export const metadata: Metadata = {
  title: "Calibrate · Apex Tutor",
};

export default function LearnEntryPage() {
  return <PreDiagnosticView />;
}
