import { put, del } from "@vercel/blob";
import { Ratelimit } from "@upstash/ratelimit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getNeonUser } from "@/lib/neon-auth";
import { CommentModerationError, moderateCommentImage, moderateCommentText } from "@/lib/comment-moderation";
import { deleteCommentByOwner, getComment, listComments, saveComment, saveRating, type StoredComment } from "@/lib/comments";
import { getArticleBySlug } from "@/lib/articles";
import { getRedis } from "@/lib/redis";
import { getClientAddress, isSameOrigin } from "@/lib/request-security";
import { isAdminSession } from "@/lib/auth";

interface Context { params: Promise<{ slug: string }> }

/** Banco e auth exigem Node (Prisma); nunca Edge. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Instância fria + Neon acordando + moderação podem passar dos 10s padrão. */
export const maxDuration = 30;

const redis = getRedis();
const commentLimiter = redis
  ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(3, "60 s"), prefix: "comments:post" })
  : null;

const createCommentSchema = z.object({
  content: z.string().trim().min(2).max(2000),
  parentId: z.string().trim().min(1).max(64).optional(),
});

const rateArticleSchema = z.object({
  rating: z.number().int().min(1).max(5),
});

function summarizeRatings(ratings: Record<string, number>, userId?: string) {
  const values = Object.values(ratings).map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= 5);
  return {
    count: values.length,
    average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0,
    mine: userId ? Number(ratings[userId] ?? 0) : 0,
  };
}

async function articleFor(context: Context) {
  const { slug } = await context.params;
  return slug.length <= 120 ? getArticleBySlug(slug) : null;
}

function displayName(user: NonNullable<Awaited<ReturnType<typeof getNeonUser>>>) {
  return user.name?.trim() || user.email.split("@")[0] || "Leitor";
}

export async function GET(_request: NextRequest, context: Context) {
  const article = await articleFor(context);
  if (!article) return NextResponse.json({ error: "Artigo não encontrado." }, { status: 404 });
  let data: Awaited<ReturnType<typeof listComments>>;
  try {
    data = await listComments(article.id);
  } catch (error) {
    // Leitura pública degrada em vez de derrubar a página: instância fria,
    // pool estourado ou Redis/Neon fora do ar não viram 500 para o visitante.
    console.error("[comments/get] falha ao ler comentários", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    data = { comments: [], ratings: {} };
  }
  const [user, admin] = await Promise.all([getNeonUser(), isAdminSession()]);
  const comments = data.comments.map((comment) => ({
    id: comment.id, authorName: comment.authorName, body: comment.body,
    imageUrl: comment.imageUrl, parentId: comment.parentId, createdAt: comment.createdAt,
    own: comment.authorId === user?.id || admin,
  }));
  return NextResponse.json({
    comments,
    rating: summarizeRatings(data.ratings, user?.id),
    user: user ? { id: user.id, name: displayName(user) } : null,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: NextRequest, context: Context) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  const user = await getNeonUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta para avaliar este artigo." }, { status: 401 });
  const article = await articleFor(context);
  if (!article) return NextResponse.json({ error: "Artigo não encontrado." }, { status: 404 });

  const parsed = rateArticleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Escolha uma nota entre 1 e 5 estrelas." }, { status: 400 });
  }

  const saved = await saveRating(article.id, user.id, parsed.data.rating);
  if (!saved) {
    return NextResponse.json({ error: "Serviço de avaliações indisponível no momento." }, { status: 503 });
  }

  const data = await listComments(article.id).catch(() => ({ comments: [], ratings: { [user.id]: parsed.data.rating } }));
  return NextResponse.json({
    rating: summarizeRatings({ ...data.ratings, [user.id]: parsed.data.rating }, user.id),
  });
}

export async function POST(request: NextRequest, context: Context) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 3 * 1024 * 1024) return NextResponse.json({ error: "Envio muito grande." }, { status: 413 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Envio inválido." }, { status: 400 });
  }

  // Honeypot anti-bot: campo oculto preenchido indica robô. Sucesso
  // silencioso, sem gravar no banco e sem tocar no cache.
  if (String(form.get("website") ?? "").trim()) {
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  const user = await getNeonUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta para comentar." }, { status: 401 });
  const article = await articleFor(context);
  if (!article) return NextResponse.json({ error: "Artigo não encontrado." }, { status: 404 });

  if (commentLimiter) {
    try {
      const byUser = await commentLimiter.limit(`user:${user.id}`);
      const byIp = byUser.success
        ? await commentLimiter.limit(`ip:${getClientAddress(request)}`)
        : byUser;
      if (!byUser.success || !byIp.success) {
        return NextResponse.json({ error: "Limite de 3 comentários por minuto. Tente novamente em instantes." }, { status: 429 });
      }
    } catch (error) {
      // Rate limit é proteção, não requisito: Upstash fora não pode virar 500
      // nem impedir alguém de comentar.
      console.warn("[comments/post] rate limit indisponível", describeError(error));
    }
  }

  const parsed = createCommentSchema.safeParse({
    content: String(form.get("body") ?? ""),
    parentId: String(form.get("parentId") ?? "").trim() || undefined,
  });
  if (!parsed.success) {
    const onContent = parsed.error.issues[0]?.path[0] === "content";
    return NextResponse.json(
      { error: onContent ? "Escreva entre 2 e 2.000 caracteres." : "Dados inválidos." },
      { status: 400 },
    );
  }
  const { content: body, parentId } = parsed.data;
  const image = form.get("image");

  if (parentId) {
    const parent = await getComment(parentId).catch(() => null);
    if (!parent || parent.articleId !== article.id || parent.parentId) return NextResponse.json({ error: "Resposta inválida." }, { status: 400 });
  }

  try {
    await moderateCommentText(`${displayName(user)}\n${body}`);
  } catch (error) {
    return moderationResponse(error);
  }

  let imageUrl: string | null = null;
  if (image instanceof File && image.size > 0) {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return NextResponse.json({ error: "Upload de imagens indisponível no momento." }, { status: 503 });
    try {
      await moderateCommentImage(image);
    } catch (error) {
      if (error instanceof CommentModerationError) return moderationResponse(error);
      console.error("[comments/post] falha na moderação da imagem", describeError(error));
      return NextResponse.json({ error: "Não foi possível validar a imagem. Tente novamente." }, { status: 503 });
    }
    try {
      const ext = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
      const blob = await put(`comments/${article.id}/${crypto.randomUUID()}.${ext}`, image, { access: "public" });
      imageUrl = blob.url;
    } catch (error) {
      console.error("[comments/post] falha no upload da imagem", describeError(error));
      return NextResponse.json({ error: "Não foi possível enviar a imagem. Tente sem ela." }, { status: 503 });
    }
  }

  const comment: StoredComment = {
    id: crypto.randomUUID(), articleId: article.id, authorId: user.id, authorName: displayName(user),
    body, imageUrl, parentId: parentId ?? null, createdAt: new Date().toISOString(),
  };

  try {
    await saveComment(comment);
  } catch (error) {
    console.error("[comments/post] falha ao salvar comentário", describeError(error));
    if (imageUrl) await del(imageUrl).catch(() => {});
    // Sem banco configurado é erro de deploy, não do leitor: diga isso em vez
    // de um "tente novamente" que nunca vai funcionar.
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ error: "Comentários estão indisponíveis: o banco não está configurado neste deploy." }, { status: 503 });
    }
    return NextResponse.json({ error: "Não foi possível salvar o comentário agora. Tente novamente." }, { status: 503 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}

function describeError(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, code: (error as { code?: string }).code };
  }
  return { name: "UnknownError" };
}

function moderationResponse(error: unknown) {
  if (error instanceof CommentModerationError) {
    return NextResponse.json({ error: error.message }, { status: error.kind === "unavailable" ? 503 : 400 });
  }
  // Falha de rede/timeout na moderação não é "conteúdo rejeitado": retorne 503
  // para o leitor saber que pode tentar de novo.
  console.error("[comments/post] moderação indisponível", describeError(error));
  return NextResponse.json({ error: "A moderação está indisponível agora. Tente novamente em instantes." }, { status: 503 });
}

export async function DELETE(request: NextRequest, context: Context) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  const user = await getNeonUser();
  const admin = await isAdminSession();
  if (!user && !admin) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const article = await articleFor(context);
  if (!article) return NextResponse.json({ error: "Artigo não encontrado." }, { status: 404 });
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Comentário inválido." }, { status: 400 });
  const comment = await getComment(id);
  if (!comment || comment.articleId !== article.id) return NextResponse.json({ error: "Comentário não encontrado." }, { status: 404 });
  // Anti-IDOR: a exclusão exige id + userId do dono gravado no banco.
  // Para o admin, o userId vem do próprio registro (moderação), nunca do cliente.
  const ownerId = admin ? comment.authorId : user!.id;
  const deleted = await deleteCommentByOwner(id, ownerId);
  if (deleted === null && await getComment(id)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 403 });
  }
  if (deleted?.imageUrl) await del(deleted.imageUrl).catch(() => {});
  return NextResponse.json({ ok: true });
}
