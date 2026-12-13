import type { Metadata } from "next";
import { MessageSquare, Reply, Settings, Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import {
  ProfileActivity,
  type ProfileCommentItem,
  type ProfileRatingItem,
  type ProfileReplyItem,
} from "@/components/profile-activity";
import { getArticles } from "@/lib/articles";
import { getUserCommentActivity } from "@/lib/comments";
import { getNeonUser } from "@/lib/neon-auth";

export const metadata: Metadata = {
  title: "Meu Perfil",
  description: "Acompanhe seus comentários feitos, respostas recebidas e avaliações nos artigos.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const user = await getNeonUser();
  if (!user) {
    redirect("/auth/sign-in?redirectTo=%2Fperfil");
  }

  const articles = await getArticles({ includeDrafts: false });
  const articleMap = new Map(articles.map((article) => [article.id, article]));

  let activity: Awaited<ReturnType<typeof getUserCommentActivity>>;
  let loadError = false;
  try {
    activity = await getUserCommentActivity(
      user.id,
      articles.map((article) => article.id),
    );
  } catch (error) {
    console.error("[perfil] falha ao carregar atividade do usuário", error);
    activity = { commentsMade: [], repliesReceived: [], ratingsGiven: {} };
    loadError = true;
  }

  const comments: ProfileCommentItem[] = activity.commentsMade.map((item) => {
    const article = articleMap.get(item.articleId);
    return {
      id: item.id,
      articleId: item.articleId,
      articleTitle: article?.title ?? "Artigo",
      articleSlug: article?.slug ?? null,
      authorName: item.authorName,
      body: item.body,
      imageUrl: item.imageUrl,
      parentId: item.parentId,
      createdAt: item.createdAt,
    };
  });

  const repliesReceived: ProfileReplyItem[] = activity.repliesReceived.map((item) => {
    const article = articleMap.get(item.articleId);
    return {
      id: item.id,
      articleId: item.articleId,
      articleTitle: article?.title ?? "Artigo",
      articleSlug: article?.slug ?? null,
      authorName: item.authorName,
      body: item.body,
      imageUrl: item.imageUrl,
      parentId: item.parentId,
      parentBody: item.parentBody ?? "",
      createdAt: item.createdAt,
    };
  });

  const ratings: ProfileRatingItem[] = Object.entries(activity.ratingsGiven).map(
    ([articleId, rating]) => {
      const article = articleMap.get(articleId);
      return {
        articleId,
        articleTitle: article?.title ?? "Artigo",
        articleSlug: article?.slug ?? null,
        rating,
      };
    },
  );

  const displayName = user.name?.trim() || user.email?.split("@")[0] || "Leitor";

  return (
    <>
      <Header />
      <main className="profile-page">
        <div className="shell">
          <header className="profile-hero">
            <div className="profile-identity">
              <span className="profile-avatar" aria-hidden="true">
                {user.image ? (
                  <Image src={user.image} alt="" width={64} height={64} />
                ) : (
                  displayName.slice(0, 1).toUpperCase()
                )}
              </span>
              <div className="profile-identity-copy">
                <span className="profile-kicker">{"//"} PERFIL DO LEITOR</span>
                <h1>{displayName}</h1>
                {user.email ? <p>{user.email}</p> : null}
              </div>
            </div>

            <div className="profile-hero-actions">
              <Link href="/account/settings" className="profile-settings-link">
                <Settings size={14} aria-hidden="true" />
                <span>Gerenciar conta</span>
              </Link>
            </div>
          </header>

          <section className="profile-stats" aria-label="Resumo da atividade">
            <div className="profile-stat">
              <span>
                <MessageSquare size={14} aria-hidden="true" /> Comentários feitos
              </span>
              <strong>{comments.length}</strong>
            </div>
            <div className="profile-stat">
              <span>
                <Reply size={14} aria-hidden="true" /> Respostas recebidas
              </span>
              <strong>{repliesReceived.length}</strong>
            </div>
            <div className="profile-stat">
              <span>
                <Star size={14} aria-hidden="true" /> Artigos avaliados
              </span>
              <strong>{ratings.length}</strong>
            </div>
          </section>

          {loadError ? (
            <p className="admin-message" role="status">
              Não foi possível carregar o histórico agora. Tente atualizar a página em instantes.
            </p>
          ) : null}

          <ProfileActivity
            comments={comments}
            repliesReceived={repliesReceived}
            ratings={ratings}
          />
        </div>
      </main>
      <Footer />
    </>
  );
}
