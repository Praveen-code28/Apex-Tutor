import type { Metadata } from "next";

import { LearningReceipt } from "@/components/apex/LearningReceipt";

export const metadata: Metadata = {
  title: "Proof receipt · Apex Tutor",
};

export default async function LearnReceiptPage({
  params,
}: {
  params: Promise<{ sessionId: string; receiptId: string }>;
}) {
  const { sessionId, receiptId } = await params;
  return <LearningReceipt receiptId={receiptId} sessionId={sessionId} />;
}
