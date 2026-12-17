"use client";

import { ArrowUpRight, MessageSquare, Reply, Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

export interface ProfileCommentItem {
  id: string;
  articleId: string;
  articleTitle: string;
  articleSlug: string | null;
  authorName: string;
  body: string;
  imageUrl: string | null;
  parentId: string | null;
  createdAt: string;
}

export interface ProfileReplyItem extends ProfileCommentItem {
  parentBody: string;
}

export interface ProfileRatingItem {
  articleId: string;
  articleTitle: string;
  articleSlug: string | null;
  rating: number;
}

type ActivityTab = "all" | "comments" | "replies";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(iso: string) {
  try {
    return dateFormatter.format(new Date(iso));
  } catch {
    return "";
  }
}

function excerptText(text: string, max = 130) {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trimEnd()}…`;
}

export function ProfileActivity({
  comments,
  repliesReceived,
  ratings,
}: {
  comments: ProfileCommentItem[];
  repliesReceived: ProfileReplyItem[];
  ratings: ProfileRatingItem[];
}) {
  const [tab, setTab] = useState<ActivityTab>("all");

  const timeline = useMemo(() => {
    const entries = [
      ...comments.map((item) => ({ kind: "comment" as const, item, time: new Date(item.createdAt).getTime() })),
      ...repliesReceived.map((item) => ({ kind: "reply" as const, item, time: new Date(item.createdAt).getTime() })),
    ];
    entries.sort((a, b) => b.time - a.time);
    return entries;
  }, [comments, repliesReceived]);

  return (
    <section className="profile-activity" aria-label="Atividade do usuário">
      <div className="profile-tabs" role="tablist" aria-label="Filtrar atividade">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "all"}
          className={tab === "all" ? "profile-tab is-active" : "profile-tab"}
          onClick={() => setTab("all")}
        >
          Atividade geral <span>{timeline.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "comments"}
          className={tab === "comments" ? "profile-tab is-active" : "profile-tab"}
          onClick={() => setTab("comments")}
        >
          <MessageSquare size={14} aria-hidden="true" /> Comentários feitos <span>{comments.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "replies"}
          className={tab === "replies" ? "profile-tab is-active" : "profile-tab"}
          onClick={() => setTab("replies")}
        >
          <Reply size={14} aria-hidden="true" /> Respostas recebidas <span>{repliesReceived.length}</span>
        </button>
      </div>

      {tab === "all" && (
        <div className="profile-feed" role="tabpanel">
          {timeline.length === 0 ? (
            <div className="empty-state profile-empty">
              <p>Você ainda não tem atividade nos artigos.</p>
              <Link className="button button-primary" href="/artigos">
                Explorar artigos <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            timeline.map((entry) =>
              entry.kind === "comment" ? (
                <CommentCard key={`c-${entry.item.id}`} item={entry.item} />
              ) : (
                <ReplyCard key={`r-${entry.item.id}`} item={entry.item} />
              ),
            )
          )}
        </div>
      )}

      {tab === "comments" && (
        <div className="profile-feed" role="tabpanel">
          {comments.length === 0 ? (
            <div className="empty-state profile-empty">
              <p>Você ainda não publicou nenhum comentário.</p>
              <Link className="button button-primary" href="/artigos">
                Ler artigos <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            comments.map((item) => <CommentCard key={item.id} item={item} />)
          )}
        </div>
      )}

      {tab === "replies" && (
        <div className="profile-feed" role="tabpanel">
          {repliesReceived.length === 0 ? (
            <div className="empty-state profile-empty">
              <p>Nenhuma resposta recebida ainda. Quando outro leitor responder a um comentário seu, ela aparecerá aqui.</p>
              <Link className="button button-secondary" href="/artigos">
                Ir para artigos <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            repliesReceived.map((item) => <ReplyCard key={item.id} item={item} />)
          )}
        </div>
      )}

      {ratings.length > 0 && (
        <section className="profile-ratings" aria-label="Artigos avaliados">
          <div className="profile-section-head">
            <span>{"//"} AVALIAÇÕES</span>
            <h2>Artigos que você avaliou</h2>
          </div>
          <div className="profile-ratings-grid">
            {ratings.map((item) => (
              <Link
                key={item.articleId}
                href={item.articleSlug ? `/artigos/${item.articleSlug}` : "/artigos"}
                className="profile-rating-card"
              >
                <span className="profile-rating-stars" aria-label={`${item.rating} de 5 estrelas`}>
                  {Array.from({ length: 5 }, (_, idx) => (
                    <Star
                      key={idx}
                      size={13}
                      aria-hidden="true"
                      className={idx < item.rating ? "is-filled" : ""}
                    />
                  ))}
                </span>
                <strong>{item.articleTitle}</strong>
                <small>
                  Abrir artigo <ArrowUpRight size={12} aria-hidden="true" />
                </small>
              </Link>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}

function CommentCard({ item }: { item: ProfileCommentItem }) {
  const href = item.articleSlug ? `/artigos/${item.articleSlug}#comentarios` : "/artigos";
  return (
    <article className="profile-item">
      <div className="profile-item-meta">
        <span className="profile-item-badge is-comment">
          <MessageSquare size={12} aria-hidden="true" />
          {item.parentId ? "Você respondeu" : "Você comentou"}
        </span>
        <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
      </div>

      <Link href={href} className="profile-item-article">
        {item.articleTitle} <ArrowUpRight size={14} aria-hidden="true" />
      </Link>

      <p className="profile-item-body">{item.body}</p>

      {item.imageUrl ? (
        <div className="profile-item-image">
          <Image src={item.imageUrl} alt="Imagem anexada ao comentário" width={420} height={240} />
        </div>
      ) : null}
    </article>
  );
}

function ReplyCard({ item }: { item: ProfileReplyItem }) {
  const href = item.articleSlug ? `/artigos/${item.articleSlug}#comentarios` : "/artigos";
  return (
    <article className="profile-item is-reply">
      <div className="profile-item-meta">
        <span className="profile-item-badge is-reply">
          <Reply size={12} aria-hidden="true" />
          <strong>{item.authorName}</strong> respondeu ao seu comentário
        </span>
        <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
      </div>

      <Link href={href} className="profile-item-article">
        {item.articleTitle} <ArrowUpRight size={14} aria-hidden="true" />
      </Link>

      {item.parentBody ? (
        <blockquote className="profile-item-quote">
          <span>Seu comentário:</span> &quot;{excerptText(item.parentBody)}&quot;
        </blockquote>
      ) : null}

      <p className="profile-item-body">{item.body}</p>

      {item.imageUrl ? (
        <div className="profile-item-image">
          <Image src={item.imageUrl} alt="Imagem anexada à resposta" width={420} height={240} />
        </div>
      ) : null}
    </article>
  );
}
