import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Studio · Apex Tutor",
};

/**
 * The legacy dark studio has been retired in favour of the light, 3-column
 * Apex flow. Every existing /studio link (landing CTA, demo room, receipt
 * back-links) now lands on the light `TutorStudioView` under /learn.
 */
export default async function StudioPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  redirect(`/learn/${sessionId}`);
}
