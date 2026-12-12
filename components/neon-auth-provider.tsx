"use client";

import { AuthUIProvider } from "@neondatabase/auth/react/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { safeRedirectPath } from "@/lib/auth-links";
import { authClient } from "@/lib/auth-client";

/**
 * O `AuthUIProvider` só é usado indiretamente (UI própria em `/auth`), mas
 * expõe `authClient`, `baseURL` e navegação por rota para widgets que venham a usá-lo.
 */
export function NeonAuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const go = (to: string, replace = false) => {
    // Destinos externos (nada hoje) seguem como navegação de página.
    if (/^https?:\/\//.test(to)) {
      window.location.href = to;
      return;
    }
    const target = safeRedirectPath(to) ?? pathname;
    if (replace) router.replace(target);
    else router.push(target);
  };

  return (
    <AuthUIProvider
      authClient={authClient}
      basePath="/auth"
      // Sem `persistClient`, o OAuth volta direto ao `callbackURL`.
      baseURL={typeof window === "undefined" ? "" : window.location.origin}
      navigate={(to: string) => go(to)}
      replace={(to: string) => go(to, true)}
      Link={Link}
      redirectTo="/"
      social={{ providers: ["google", "github"] }}
      credentials={{ forgotPassword: false, usernameRequired: false }}
      signUp={{ fields: ["name"] }}
      emailVerification={false}
      organization={false}
      toast={() => {}}
    >
      {children}
    </AuthUIProvider>
  );
}
