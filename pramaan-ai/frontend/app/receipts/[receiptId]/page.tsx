import type { Metadata } from "next";

import { ReceiptClient } from "@/components/ReceiptClient";

export const metadata: Metadata = {
  title: "Proof receipt · Apex Tutor",
};

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ receiptId: string }>;
}) {
  const { receiptId } = await params;
  return <ReceiptClient receiptId={receiptId} />;
}
