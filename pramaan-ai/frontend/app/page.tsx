import type { Metadata } from "next";

import { LandingView } from "@/components/apex/LandingView";

export const metadata: Metadata = {
  title: "Apex Tutor — The Verifiable AI Tutor",
  description:
    "A zero-cost, fully local AI tutor that maps failures to broken prerequisites, blocks answer leakage before the first token, and mints SHA-256 proof-of-learning receipts.",
};

export default function HomePage() {
  return <LandingView />;
}
