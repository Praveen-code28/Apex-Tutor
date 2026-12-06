import type { Metadata } from "next";

import { TransferTestView } from "@/components/apex/TransferTestView";

export const metadata: Metadata = {
  title: "Transfer test · Apex Tutor",
};

export default async function LearnTransferPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return <TransferTestView sessionId={sessionId} />;
}
