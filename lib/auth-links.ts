/** Páginas de login/cadastro do site (apresentação própria sobre o Neon Auth). */
export const AUTH_PATHS = ["sign-in", "sign-up"] as const;
export type AuthPath = (typeof AUTH_PATHS)[number];

export function isAuthPath(path: string): path is AuthPath {
  return (AUTH_PATHS as readonly string[]).includes(path);
}

/**
 * Só aceita caminhos internos ("/artigos/slug?x=1"). Bloqueia "//host",
 * "/\host" e esquemas, evitando open redirect no retorno do login.
 */
export function safeRedirectPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  try {
    return new URL(value, "http://local").origin === "http://local" ? value : null;
  } catch {
    return null;
  }
}
