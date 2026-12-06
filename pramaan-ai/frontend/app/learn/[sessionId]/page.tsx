import type { Metadata } from "next";

import { TutorStudioView } from "@/components/apex/TutorStudioView";

export const metadata: Metadata = {
  title: "Studio · Apex Tutor",
};

export default async function LearnStudioPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return <TutorStudioView sessionId={sessionId} />;
}
