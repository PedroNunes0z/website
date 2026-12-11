import { createNeonAuth } from "@neondatabase/auth/next/server";

/**
 * Configuração do Neon Auth (Managed Better Auth).
 * - baseUrl: endpoint público (NEXT_PUBLIC_NEON_AUTH_URL inclui o path /auth).
 * - secret: NEON_AUTH_COOKIE_SECRET dedicado quando existir; AUTH_SECRET
 *   (44+ caracteres) como reserva, pois o projeto já o provisiona.
 */
export const neonAuthConfig = {
  baseUrl: process.env.NEXT_PUBLIC_NEON_AUTH_URL ?? "",
  cookies: {
    secret: process.env.NEON_AUTH_COOKIE_SECRET ?? process.env.AUTH_SECRET ?? "",
  },
};

export const auth = createNeonAuth(neonAuthConfig);

/** Usuário da sessão do Neon Auth no servidor (nunca confie em userId do cliente). */
export async function getNeonUser() {
  const { data: session } = await auth.getSession();
  return session?.user ?? null;
}
