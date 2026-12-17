"use client";

import { GitHubIcon, GoogleIcon } from "@neondatabase/auth/react/ui";
import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { safeRedirectPath } from "@/lib/auth-links";
import { authClient } from "@/lib/auth-client";

type Provider = "github" | "google";
type Mode = "sign-in" | "sign-up";

const COPY = {
  "sign-in": {
    action: "Entrar com e-mail",
    busy: "Entrando...",
    switchLabel: "Primeira vez aqui?",
    switchAction: "Criar conta",
  },
  "sign-up": {
    action: "Criar minha conta",
    busy: "Criando conta...",
    switchLabel: "Já tem conta?",
    switchAction: "Entrar",
  },
} as const;

function switchHref(mode: Mode, next: string) {
  return `/auth/${mode}${next !== "/" ? `?redirectTo=${encodeURIComponent(next)}` : ""}`;
}

/** Destino só interno; o OAuth/link nunca levam para outro domínio. */
function nextPath(redirectTo: string | null) {
  return safeRedirectPath(redirectTo) ?? "/";
}

/**
 * O Neon Auth (Better Auth) só aceita `callbackURL` absoluto: relativo vira
 * `INVALID_CALLBACKURL` e o botão do provedor não faz nada.
 */
function absoluteUrl(path: string) {
  // Só roda no clique (navegador), nunca durante o SSR.
  return new URL(path, window.location.origin).toString();
}

const OAUTH_ERRORS: Record<string, string> = {
  account_not_linked:
    "Já existe uma conta com este e-mail usando outro método (e-mail/senha, Google ou GitHub). Entre com o método original e depois vincule o outro provedor nas configurações da conta.",
  access_denied: "Login cancelado no provedor. Tente novamente quando quiser.",
  email_not_found: "O provedor não retornou um e-mail válido para concluir o login.",
  unable_to_link_account: "Não foi possível vincular esta conta ao provedor selecionado.",
  state_mismatch: "A sessão de login expirou durante o redirecionamento. Tente novamente.",
};

function formatAuthError(code: string | null | undefined) {
  if (!code) return "";
  const normalized = code.trim().toLowerCase();
  return (
    OAUTH_ERRORS[normalized] ??
    `Não foi possível concluir o login (${code}). Tente novamente ou entre com e-mail e senha.`
  );
}

function Providers({ next, initialError }: { next: string; initialError?: string | null }) {
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState(() => formatAuthError(initialError));

  const connect = async (provider: Provider) => {
    setPending(provider);
    setError("");
    try {
      // O cliente redireciona para o provedor; `callbackURL` é para onde o
      // Neon Auth devolve o leitor já autenticado, e `errorCallbackURL` traz
      // erros como `account_not_linked` de volta para a tela de login.
      const result = await authClient.signIn.social({
        provider,
        callbackURL: absoluteUrl(next),
        errorCallbackURL: absoluteUrl(switchHref("sign-in", next)),
      });
      if (result?.error) {
        setError(result.error.message || "Não foi possível abrir o provedor agora. Tente de novo em instantes.");
        setPending(null);
        return;
      }
      if (result?.data?.url) {
        window.location.assign(result.data.url);
      }
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : "Não foi possível abrir o provedor agora. Tente de novo em instantes.",
      );
      setPending(null);
    }
  };

  return (
    <div className="auth-form-providers">
      <button type="button" className="auth-provider-button" disabled={pending !== null} onClick={() => void connect("github")}>
        {pending === "github" ? <Loader2 className="spin" size={16} aria-hidden="true" /> : <GitHubIcon />} GitHub
      </button>
      <button type="button" className="auth-provider-button" disabled={pending !== null} onClick={() => void connect("google")}>
        {pending === "google" ? <Loader2 className="spin" size={16} aria-hidden="true" /> : <GoogleIcon />} Google
      </button>
      {error && <p className="auth-form-error" role="alert">{error}</p>}
    </div>
  );
}

function Credentials({
  mode,
  setMode,
  next,
  onAuthenticated,
}: {
  mode: Mode;
  setMode: (mode: Mode) => void;
  next: string;
  onAuthenticated: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const credentials = { email: email.trim(), password };
      const result =
        mode === "sign-in"
          ? await authClient.signIn.email({ ...credentials, rememberMe: true })
          : await authClient.signUp.email({ ...credentials, name: name.trim() });
      if (result?.error) throw new Error(result.error.message || "Revise os dados e tente de novo.");
      onAuthenticated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível agora. Tente em instantes.");
      setPending(false);
    }
  };

  return (
    <form className="auth-form-credentials" onSubmit={submit}>
      <div className="auth-form-tabs" role="tablist" aria-label="Entrar ou criar conta">
        {(["sign-in", "sign-up"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            className={mode === value ? "active" : undefined}
            onClick={() => { setMode(value); setError(""); }}
          >
            {value === "sign-in" ? "Entrar" : "Criar conta"}
          </button>
        ))}
      </div>
      <div className="auth-form-fields">
        {mode === "sign-up" && (
          <label>
            <span>Nome</span>
            <input autoComplete="name" maxLength={64} placeholder="Como quer ser chamado" value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
        )}
        <label>
          <span>E-mail</span>
          <input type="email" autoComplete="email" placeholder="voce@email.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          <span>Senha</span>
          <input type="password" autoComplete={mode === "sign-in" ? "current-password" : "new-password"} minLength={8} placeholder="Mínimo de 8 caracteres" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
      </div>
      {error && <p className="auth-form-error" role="alert">{error}</p>}
      <button className="auth-form-primary" type="submit" disabled={pending || (mode === "sign-up" && name.trim().length < 2)}>
        {pending ? <Loader2 className="spin" size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
        {pending ? COPY[mode].busy : COPY[mode].action}
      </button>
      <p className="auth-form-switch">
        <span>{COPY[mode].switchLabel}</span>
        <Link href={switchHref(mode === "sign-in" ? "sign-up" : "sign-in", next)}>{COPY[mode].switchAction}</Link>
      </p>
    </form>
  );
}

interface AuthFormProps {
  /** `?redirectTo=` da página; ignorado se não for caminho interno. */
  redirectTo: string | null;
  /** Aba inicial quando usado na rota `/auth/sign-in` ou `/auth/sign-up`. */
  initialMode?: Mode;
  /** Código de erro retornado no callback OAuth (ex.: `account_not_linked`). */
  initialError?: string | null;
  /** Na página do artigo o login acontece sem sair dali. */
  onAuthenticated?: () => void;
  compact?: boolean;
}

export function AuthForm({
  redirectTo,
  initialMode = "sign-in",
  initialError = null,
  onAuthenticated,
  compact = false,
}: AuthFormProps) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const next = nextPath(redirectTo);
  const handleAuthenticated = useCallback(() => {
    if (onAuthenticated) {
      onAuthenticated();
      return;
    }
    // Redirecionamento completo garante que a sessão recém-criada seja lida
    // imediatamente tanto pela navbar quanto por páginas server-side (ex.: /perfil).
    window.location.assign(next);
  }, [next, onAuthenticated]);

  return (
    <div className={compact ? "auth-form auth-form-compact" : "auth-form"}>
      {!compact && (
        <>
          <p className="auth-form-overline">{mode === "sign-in" ? "Bem-vindo de volta" : "Crie sua conta"}</p>
          <h1 className="auth-form-title">
            {mode === "sign-in" ? "Entrar" : "Criar conta"}
            <span>.</span>
          </h1>
          <p className="auth-form-note">A conta serve para comentar, responder e avaliar artigos. Seu e-mail não aparece publicamente.</p>
        </>
      )}
      <Providers next={next} initialError={initialError} />
      <p className="auth-form-split"><span>ou com e-mail</span></p>
      <Credentials mode={mode} setMode={setMode} next={next} onAuthenticated={handleAuthenticated} />
    </div>
  );
}
