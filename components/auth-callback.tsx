"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { safeRedirectPath } from "@/lib/auth-links";
import { authClient } from "@/lib/auth-client";

/**
 * Destino do OAuth (Better Auth `baseURL`). O cliente lê o `?neon_auth_session_verifier=`
 * da URL, pega a sessão e só então seguimos para o `?redirectTo=` interno.
 */
export function AuthCallback({ redirectTo }: { redirectTo: string | null }) {
  const router = useRouter();
  const next = safeRedirectPath(redirectTo) ?? "/";
  const { data, isPending, refetch } = authClient.useSession();
  const signedIn = Boolean(data?.user);
  const retriedRef = useRef(false);

  useEffect(() => {
    if (signedIn) {
      router.replace(next);
      return;
    }
    if (!isPending && !retriedRef.current) {
      retriedRef.current = true;
      void refetch?.();
    }
  }, [signedIn, isPending, next, refetch, router]);

  return (
    <main className="auth-callback">
      <Loader2 className="spin" size={22} aria-hidden="true" />
      <p>Concluindo o login...</p>
    </main>
  );
}
