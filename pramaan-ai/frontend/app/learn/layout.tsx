import type { Metadata } from "next";

import { FlowProvider } from "@/components/apex/FlowProvider";

export const metadata: Metadata = {
  title: "Guided flow · Apex Tutor",
  description:
    "A guided, light-theme learning flow: calibrate your start, learn in the studio, prove transfer, teach a Novice AI, and mint a proof-of-learning receipt.",
};

export default function LearnLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <FlowProvider>
      <div className="apex-root min-h-dvh bg-apex-surface">{children}</div>
    </FlowProvider>
  );
}
