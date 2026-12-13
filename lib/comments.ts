import type { Comment } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getReadRedis, getRedis } from "@/lib/redis";

export interface StoredComment {
  id: string;
  articleId: string;
  authorId: string;
  authorName: string;
  body: string;
  imageUrl: string | null;
  parentId: string | null;
  createdAt: string;
}

const ratingKey = (articleId: string) => `pedronunes:comments:v1:${articleId}:ratings`;
const commentsCacheKey = (postId: string) => `comments:${postId}`;
const COMMENTS_CACHE_TTL_SECONDS = 3600;

function toStored(comment: Comment): StoredComment {
  return {
    id: comment.id,
    articleId: comment.postId,
    authorId: comment.userId,
    authorName: comment.authorName,
    body: comment.content,
    imageUrl: comment.imageUrl,
    parentId: comment.parentId,
    createdAt: comment.createdAt.toISOString(),
  };
}

/**
 * Redis é cache e ranking auxiliar, nunca fonte da verdade: qualquer falha
 * do Upstash (token, cota, rede) é ignorada e o banco responde.
 */
async function safely<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.warn(`[comments] Redis indisponível em ${label}`, error instanceof Error ? error.name : error);
    return null;
  }
}

export async function invalidateCommentsCache(postId: string) {
  const redis = getRedis();
  if (!redis) return;
  await safely("invalidate", () => redis.del(commentsCacheKey(postId)));
}

export async function listComments(postId: string) {
  const redis = getReadRedis();

  let comments = redis ? await safely("cache", () => redis.get<StoredComment[]>(commentsCacheKey(postId))) : null;

  if (!comments) {
    const rows = await prisma.comment.findMany({
      where: { postId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    comments = rows.map(toStored);
    if (redis) {
      const snapshot = comments;
      await safely("cache-set", () =>
        redis.set(commentsCacheKey(postId), snapshot, { ex: COMMENTS_CACHE_TTL_SECONDS }),
      );
    }
  }

  const ratings = (redis ? await safely("ratings", () => redis.hgetall<Record<string, number>>(ratingKey(postId))) : null) ?? {};
  return { comments, ratings };
}

export async function getComment(id: string) {
  const comment = await prisma.comment.findUnique({ where: { id } });
  return comment ? toStored(comment) : null;
}

export async function saveComment(comment: StoredComment) {
  const created = await prisma.comment.create({
    data: {
      id: comment.id,
      postId: comment.articleId,
      userId: comment.authorId,
      authorName: comment.authorName,
      content: comment.body,
      imageUrl: comment.imageUrl,
      parentId: comment.parentId,
    },
  });
  await invalidateCommentsCache(comment.articleId);
  return toStored(created);
}

/**
 * Exclui somente se o registro pertencer ao userId informado (anti-IDOR).
 * Retorna a imagem anexada quando apaga; null quando não apaga nada.
 */
export async function deleteCommentByOwner(id: string, userId: string) {
  const existing = await prisma.comment.findUnique({
    where: { id },
    select: { postId: true, imageUrl: true },
  });
  if (!existing) return null;

  const result = await prisma.comment.deleteMany({ where: { id, userId } });
  if (result.count === 0) return null;

  await invalidateCommentsCache(existing.postId);
  return { imageUrl: existing.imageUrl };
}

/** Grava a nota do leitor; `false` quando o Redis não está configurado. */
export async function saveRating(articleId: string, userId: string, rating: number) {
  const redis = getRedis();
  if (!redis) return false;
  const saved = await safely("rating-set", () => redis.hset(ratingKey(articleId), { [userId]: rating }));
  return saved !== null;
}

export interface UserActivityComment extends StoredComment {
  parentAuthorName?: string | null;
  parentBody?: string | null;
}

export interface UserCommentActivity {
  commentsMade: UserActivityComment[];
  repliesReceived: UserActivityComment[];
  ratingsGiven: Record<string, number>;
}

/**
 * Busca os comentários feitos pelo usuário, as respostas que outros leitores
 * deixaram nos comentários dele e as notas dadas nos artigos informados.
 */
export async function getUserCommentActivity(
  userId: string,
  articleIds: string[] = [],
): Promise<UserCommentActivity> {
  const myRows = await prisma.comment.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const myCommentIds = myRows.map((row) => row.id);
  const myById = new Map(myRows.map((row) => [row.id, row]));

  const parentIdsToLookup = Array.from(
    new Set(
      myRows
        .map((row) => row.parentId)
        .filter((id): id is string => Boolean(id) && !myById.has(id!)),
    ),
  );

  const [replyRows, parentRows] = await Promise.all([
    myCommentIds.length
      ? prisma.comment.findMany({
          where: {
            parentId: { in: myCommentIds },
            userId: { not: userId },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : Promise.resolve([]),
    parentIdsToLookup.length
      ? prisma.comment.findMany({
          where: { id: { in: parentIdsToLookup } },
          select: { id: true, authorName: true, content: true },
        })
      : Promise.resolve([]),
  ]);

  const parentById = new Map(parentRows.map((row) => [row.id, row]));

  const commentsMade: UserActivityComment[] = myRows.map((row) => {
    const parent = row.parentId ? myById.get(row.parentId) ?? parentById.get(row.parentId) : null;
    return {
      ...toStored(row),
      parentAuthorName: parent?.authorName ?? null,
      parentBody: parent?.content ?? null,
    };
  });

  const repliesReceived: UserActivityComment[] = replyRows.map((row) => {
    const parent = row.parentId ? myById.get(row.parentId) : null;
    return {
      ...toStored(row),
      parentAuthorName: parent?.authorName ?? null,
      parentBody: parent?.content ?? null,
    };
  });

  const ratingsGiven: Record<string, number> = {};
  const redis = getReadRedis();
  if (redis && articleIds.length > 0) {
    const results = await Promise.all(
      articleIds.map(async (articleId) => {
        const value = await safely("user-rating", () => redis.hget<number | string>(ratingKey(articleId), userId));
        return [articleId, Number(value)] as const;
      }),
    );
    for (const [articleId, score] of results) {
      if (Number.isInteger(score) && score >= 1 && score <= 5) {
        ratingsGiven[articleId] = score;
      }
    }
  }

  return { commentsMade, repliesReceived, ratingsGiven };
}
