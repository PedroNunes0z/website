"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { authClient } from "@/lib/auth-client";

/**
 * Barra do artigo: a logo leva para a home e o voltar usa o histórico, sem
 * repetir os links do header global — leitura primeiro, navegação depois.
 */
export function ArticleBar() {
  const pathname = usePathname();
  const { data } = authClient.useSession();
  const user = data?.user;

  const signInHref = `/auth/sign-in?redirectTo=${encodeURIComponent(pathname || "/")}`;

  return (
    <div className="article-bar">
      <Link href="/" className="brand" aria-label="Pedro Nunes, página inicial">
        Pedro Nunes<span>.</span>
      </Link>
      <div className="article-bar-actions">
        <Link href="/artigos" className="article-back">
          <ArrowLeft aria-hidden="true" /> Voltar
        </Link>
        {user ? null : (
          <Link className="article-bar-signin" href={signInHref}>
            Entrar
          </Link>
        )}
      </div>
    </div>
  );
}
