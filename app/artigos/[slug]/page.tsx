import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight, CalendarDays, Clock3 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AsciiField } from "@/components/ascii-field";
import { ArticleCard } from "@/components/article-card";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ArticleComments } from "@/components/article-comments";
import { CopyContent } from "@/components/copy-content";
import { getArticleBySlug, getArticles, getRelatedArticles } from "@/lib/articles";

interface ArticlePageProps {
  params: Promise<{ slug: string }>;
}

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export async function generateMetadata({ params }: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticleBySlug(slug);
  if (!article) return { title: "Artigo não encontrado" };

  return {
    title: article.title,
    description: article.excerpt,
    openGraph: {
      type: "article",
      title: article.title,
      description: article.excerpt,
      publishedTime: article.publishedAt,
      modifiedTime: article.updatedAt,
      tags: article.tags,
      images: article.coverImage ? [{ url: article.coverImage }] : [],
    },
    twitter: {
      card: article.coverImage ? "summary_large_image" : "summary",
      title: article.title,
      description: article.excerpt,
      images: article.coverImage ? [article.coverImage] : [],
    },
  };
}

export const dynamic = "force-dynamic";

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params;
  const articles = await getArticles();
  const article = articles.find((item) => item.slug === slug);
  if (!article) notFound();
  const relatedArticles = getRelatedArticles(article, articles, 3);

  return (
    <>
      <Header />
      <main className="article-page">
        {/* Gradiente ASCII suave no fundo do topo do artigo para dar textura sem disputar leitura. */}
        <div className="article-bg" aria-hidden="true">
          <AsciiField
            muted
            shape="rise"
            cellSize={14}
            scale={1.35}
            density={0.75}
            glyphOpacity={0.28}
            speed={0.45}
            flow={0.4}
            scrambleRadius={0.14}
            clickEffect="wave"
          />
        </div>
        <header className="article-header shell">
          <Link href="/artigos" className="back-link"><ArrowLeft aria-hidden="true" /> Todos os artigos</Link>
          <div className="tag-row article-header-tags">
            {article.tags.map((tag) => <span key={tag}>{tag}</span>)}
          </div>
          <h1>{article.title}</h1>
          <p>{article.excerpt}</p>
          <div className="article-byline">
            <span><CalendarDays aria-hidden="true" /> {dateFormatter.format(new Date(article.publishedAt))}</span>
            <span><Clock3 aria-hidden="true" /> {article.readingTime} min de leitura</span>
            <CopyContent text={article.content} label="Copiar Markdown" className="article-copy-markdown" />
          </div>
        </header>

        {article.coverImage ? (
          <div className="article-cover shell">
            <Image src={article.coverImage} alt="" width={1400} height={788} priority sizes="(max-width: 1180px) 100vw, 1180px" />
          </div>
        ) : null}

        <article className="article-body shell">
          <aside className="article-aside">
            <span>Escrito por</span>
            <strong>Pedro Nunes</strong>
            <span>Full Stack Developer</span>
          </aside>
          <MarkdownRenderer content={article.content} />
        </article>
        <ArticleComments slug={slug} />

        {relatedArticles.length > 0 ? (
          <section className="article-related shell" aria-labelledby="related-articles-heading">
            <div className="article-related-head">
              <div>
                <span className="article-related-kicker">Continue lendo</span>
                <h2 id="related-articles-heading">Artigos relacionados</h2>
              </div>
              <Link href="/artigos" className="text-link">
                <span>Todos os artigos</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="article-grid">
              {relatedArticles.map((item, index) => (
                <ArticleCard article={item} index={index} key={item.id} />
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <Footer />
    </>
  );
}
