import type { Metadata } from "next";

import { StudioClient } from "@/components/StudioClient";

export const metadata: Metadata = {
  title: "Studio · Apex Tutor",
};

export default async function StudioPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return <StudioClient sessionId={sessionId} />;
}
