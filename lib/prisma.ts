import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as { prisma?: PrismaClient; prismaConfigWarned?: boolean };

/**
 * A env é lida no primeiro query, não no import: um deploy sem DATABASE_URL
 * falhava com `PrismaClientInitializationError` no meio do comentário. Aqui
 * ela falha na hora do boot com a mensagem do que falta configurar.
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl && !globalForPrisma.prismaConfigWarned) {
  globalForPrisma.prismaConfigWarned = true;
  console.error(
    "[prisma] DATABASE_URL ausente neste ambiente: comentários e escritas no banco vão falhar. " +
      "Confira se a variável está no escopo deste deploy (Vercel > Settings > Environment Variables, " +
      "Production e Preview, e um novo deploy depois de adicioná-la).",
  );
}

// Runtime serverless (Vercel): o cliente é reusado entre invocações da mesma
// instância fria e se conecta pelo pooler do Neon (DATABASE_URL com -pooler),
// que é o caminho seguro para funções efêmeras.
export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  log: process.env.NODE_ENV === "production" ? ["error"] : ["warn", "error"],
});

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
