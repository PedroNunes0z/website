"use client";

import { NeonAuthUIProvider } from "@neondatabase/auth/react/ui";
import type { ReactNode } from "react";
import { authClient } from "@/lib/auth-client";

export function NeonAuthProvider({ children }: { children: ReactNode }) {
  return <NeonAuthUIProvider authClient={authClient}>{children}</NeonAuthUIProvider>;
}
