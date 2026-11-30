import type { Metadata } from "next";

import { AuthForm } from "@/components/auth-form";
import { AuthPanel } from "@/components/auth-panel";

export const metadata: Metadata = {
  title: "Sign in · AegisPass",
  description: "Authenticate to the AegisPass control plane with a passkey.",
};

export default function LoginPage() {
  return (
    <AuthPanel mode="login">
      <AuthForm mode="login" />
    </AuthPanel>
  );
}
