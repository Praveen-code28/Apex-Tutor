import type { Metadata } from "next";

import { AuthForm } from "@/components/auth-form";
import { AuthPanel } from "@/components/auth-panel";

export const metadata: Metadata = {
  title: "Enrol · AegisPass",
  description: "Create a human principal bound to a WebAuthn passkey.",
};

export default function RegisterPage() {
  return (
    <AuthPanel mode="register">
      <AuthForm mode="register" />
    </AuthPanel>
  );
}
