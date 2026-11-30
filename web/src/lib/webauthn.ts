"use client";

/** Browser-side WebAuthn ceremonies. */

import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

import { requestJson } from "./client-http";
import type { SessionResponse } from "./types";

export type CeremonyPhase = "challenge" | "authenticator" | "verify";

type OptionsEnvelope = {
  token: string;
  options: PublicKeyCredentialCreationOptionsJSON &
    PublicKeyCredentialRequestOptionsJSON;
};

export async function registerWithPasskey(
  email: string,
  displayName: string,
  onPhase?: (phase: CeremonyPhase) => void,
): Promise<SessionResponse> {
  onPhase?.("challenge");
  const envelope = await requestJson<OptionsEnvelope>(
    "/api/auth/register/options",
    {
      method: "POST",
      body: JSON.stringify({ email, display_name: displayName }),
    },
  );

  onPhase?.("authenticator");
  const credential = await startRegistration({
    optionsJSON:
      envelope.options as unknown as PublicKeyCredentialCreationOptionsJSON,
  });

  onPhase?.("verify");
  return requestJson<SessionResponse>("/api/auth/register/verify", {
    method: "POST",
    body: JSON.stringify({
      token: envelope.token,
      credential,
      name: "Passkey",
    }),
  });
}

export async function loginWithPasskey(
  email: string,
  onPhase?: (phase: CeremonyPhase) => void,
): Promise<SessionResponse> {
  onPhase?.("challenge");
  const envelope = await requestJson<OptionsEnvelope>(
    "/api/auth/login/options",
    {
      method: "POST",
      body: JSON.stringify({ email }),
    },
  );

  onPhase?.("authenticator");
  const credential = await startAuthentication({
    optionsJSON:
      envelope.options as unknown as PublicKeyCredentialRequestOptionsJSON,
  });

  onPhase?.("verify");
  return requestJson<SessionResponse>("/api/auth/login/verify", {
    method: "POST",
    body: JSON.stringify({ token: envelope.token, credential }),
  });
}
