import type { Metadata } from "next";

import { DashboardView } from "@/components/apex/DashboardView";

export const metadata: Metadata = {
  title: "Dashboard · Apex Tutor",
};

export default function DashboardPage() {
  return <DashboardView />;
}
