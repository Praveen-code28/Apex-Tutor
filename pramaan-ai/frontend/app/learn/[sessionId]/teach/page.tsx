import type { Metadata } from "next";

import { TeachNoviceStudio } from "@/components/apex/TeachNoviceStudio";

export const metadata: Metadata = {
  title: "Teach the Novice AI · Apex Tutor",
};

export default async function LearnTeachPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return <TeachNoviceStudio sessionId={sessionId} />;
}
