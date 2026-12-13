import GradientASCII from "@/components/GradientASCII";
import { AuthForm } from "@/components/auth-form";
import { AuthCallback } from "@/components/auth-callback";
import { isAuthPath, safeRedirectPath } from "@/lib/auth-links";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

type AuthPageProps = {
  params: Promise<{ path: string }>;
  searchParams: Promise<{
    redirectTo?: string | string[];
    error?: string | string[];
    error_description?: string | string[];
  }>;
};

export const dynamic = "force-dynamic";

export default async function AuthPage({ params, searchParams }: AuthPageProps) {
  const { path } = await params;
  const { redirectTo, error } = await searchParams;
  const feedback = Array.isArray(redirectTo) ? redirectTo[0] : redirectTo;
  const authError = Array.isArray(error) ? error[0] : error;

  if (path === "callback") {
    if (authError) {
      const qs = new URLSearchParams({ error: authError });
      const safe = safeRedirectPath(feedback);
      if (safe) qs.set("redirectTo", safe);
      redirect(`/auth/sign-in?${qs.toString()}`);
    }
    return <AuthCallback redirectTo={feedback ?? null} />;
  }
  if (!isAuthPath(path)) notFound();

  const other = path === "sign-in" ? "sign-up" : "sign-in";

  return (
    <main className="auth-layout">
      <div className="auth-eclipse" aria-hidden="true">
        <GradientASCII
          colors={["#a63f08", "#ff8d4f", "#a5d8ff"]}
          shape="eclipse"
          characters=" 01"
          cellSize={15}
          density={0.8}
          glyphOpacity={0.85}
          glow={0.2}
          depthOfField={0}
          flicker={0.2}
          softness={0.5}
          scale={0.75}
          flow={0.5}
          speed={1}
          gradientOpacity={0.9}
          grain={0.08}
          variation={7}
          mouseInteraction
          scrambleRadius={0.1}
          clickEffect="wave"
          intro
          lightMode={false}
        />
        <div className="auth-eclipse-caption">
          <span>Pedro Nunes</span>
          <p>Um único login para comentar, avaliar e responder no blog.</p>
        </div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-box">
          <Link href="/" className="auth-form-brand" aria-label="Pedro Nunes, página inicial">
            Pedro Nunes<span>.</span>
          </Link>
          <AuthForm
            initialMode={path}
            redirectTo={safeRedirectPath(feedback) ?? null}
            initialError={authError ?? null}
          />
          <p className="auth-form-foot">
            <Link href={`/auth/${other}${feedback ? `?redirectTo=${encodeURIComponent(feedback)}` : ""}`}>
              {path === "sign-in" ? "Ainda não tem conta? Criar agora" : "Já tem conta? Entrar"}
            </Link>
            <span>ou</span>
            <Link href="/">Voltar ao site</Link>
          </p>
        </div>
      </div>
    </main>
  );
}
