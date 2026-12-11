import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as { prisma?: PrismaClient };

// Runtime serverless (Vercel): o cliente é reusado entre invocações da mesma
// instância fria e se conecta pelo pooler do Neon (DATABASE_URL com -pooler),
// que é o caminho seguro para funções efêmeras.
export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  log: process.env.NODE_ENV === "production" ? ["error"] : ["warn", "error"],
});

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
