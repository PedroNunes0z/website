"use client";

import {
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  LogOut,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChangeEvent, MouseEvent, useEffect, useRef, useState } from "react";
import { AdminProjects } from "@/components/admin-projects";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { TiptapEditor } from "@/components/tiptap-editor";
import type { Article, ArticleStatus, Project } from "@/lib/types";

interface EditorState {
  id?: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImage: string;
  tags: string;
  status: ArticleStatus;
  featured: boolean;
  publishedAt: string;
}

interface SidebarContextMenu {
  x: number;
  y: number;
  article: Article;
}

function toInputDate(value = new Date().toISOString()) {
  return value.slice(0, 16);
}

const blankArticle = (): EditorState => ({
  title: "",
  slug: "",
  excerpt: "",
  content: "## Comece por aqui\n\nEscreva o conteúdo do artigo.",
  coverImage: "",
  tags: "",
  status: "draft",
  featured: false,
  publishedAt: toInputDate(),
});

function articleToEditor(article: Article): EditorState {
  return {
    ...article,
    tags: article.tags.join(", "),
    publishedAt: toInputDate(article.publishedAt),
  };
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function AdminDashboard({
  initialArticles,
  initialProjects,
  storageConfigured,
}: {
  initialArticles: Article[];
  initialProjects: Project[];
  storageConfigured: boolean;
}) {
  const router = useRouter();
  const [articles, setArticles] = useState(initialArticles);
  const [editor, setEditor] = useState<EditorState>(
    initialArticles[0] ? articleToEditor(initialArticles[0]) : blankArticle(),
  );
  const [editorMode, setEditorMode] = useState<"visual" | "markdown" | "preview">("visual");
  const [tab, setTab] = useState<"articles" | "projects">("articles");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [contextMenu, setContextMenu] = useState<SidebarContextMenu | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  function update<K extends keyof EditorState>(key: K, value: EditorState[K]) {
    setEditor((current) => ({ ...current, [key]: value }));
  }

  function updateTitle(title: string) {
    setEditor((current) => ({
      ...current,
      title,
      slug: current.id ? current.slug : slugify(title),
    }));
  }

  async function refreshArticles() {
    const response = await fetch("/api/admin/articles");
    if (response.ok) {
      const data = await response.json();
      setArticles(data.articles);
    }
  }

  async function save(override?: EditorState) {
    const target = override ?? editor;
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/admin/articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...target,
        tags: target.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        publishedAt: new Date(target.publishedAt).toISOString(),
      }),
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);

    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível salvar.");
      return;
    }

    setEditor(articleToEditor(data.article));
    await refreshArticles();
    setMessage(data.article.status === "published" ? "Artigo publicado com sucesso." : "Rascunho salvo com sucesso.");
  }

  async function removeArticleById(articleId: string) {
    if (!window.confirm("Excluir este artigo de forma permanente?")) return;
    setBusy(true);
    const response = await fetch(`/api/admin/articles/${articleId}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível excluir.");
      return;
    }
    await refreshArticles();
    if (editor.id === articleId) {
      setEditor(blankArticle());
    }
    setMessage("Artigo excluído.");
  }

  async function uploadFile(file: File): Promise<string | null> {
    setBusy(true);
    setMessage("Enviando imagem...");
    const form = new FormData();
    form.append("file", file);
    const response = await fetch("/api/admin/upload", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível enviar a imagem.");
      return null;
    }
    setMessage("Imagem enviada com sucesso.");
    return typeof data.url === "string" ? data.url : null;
  }

  async function uploadCoverImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const url = await uploadFile(file);
    if (url) update("coverImage", url);
  }

  function handleArticleContextMenu(event: MouseEvent<HTMLButtonElement>, article: Article) {
    event.preventDefault();
    const menuWidth = 210;
    const menuHeight = 220;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(12, x), y: Math.max(12, y), article });
  }

  function duplicateArticle(article: Article) {
    const copy = articleToEditor(article);
    setEditor({
      ...copy,
      id: undefined,
      title: `${copy.title} (cópia)`,
      slug: `${copy.slug}-copia`,
      status: "draft",
      publishedAt: toInputDate(),
    });
    setMessage("Cópia criada no editor como rascunho. Clique em Salvar para gravar.");
  }

  async function toggleArticleStatus(article: Article) {
    const nextStatus: ArticleStatus = article.status === "published" ? "draft" : "published";
    const nextState: EditorState = { ...articleToEditor(article), status: nextStatus };
    await save(nextState);
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.replace("/admin/login");
    router.refresh();
  }

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <div>
          <p className="brand">Pedro Nunes<span>.</span></p>
          <span className="admin-label">Editorial console</span>
        </div>
        <nav aria-label="Ações administrativas">
          <button type="button" aria-pressed={tab === "articles"} onClick={() => setTab("articles")}>Artigos</button>
          <button type="button" aria-pressed={tab === "projects"} onClick={() => setTab("projects")}>Projetos</button>
          <Link href="/" target="_blank">Ver site <ExternalLink aria-hidden="true" /></Link>
          <button type="button" onClick={logout}>Sair <LogOut aria-hidden="true" /></button>
        </nav>
      </header>

      {!storageConfigured ? (
        <div className="admin-warning" role="status">
          <strong>Modo de demonstração.</strong> Configure as variáveis do Upstash Redis para salvar, publicar e excluir artigos e projetos.
        </div>
      ) : null}

      {tab === "projects" ? (
        <AdminProjects initialProjects={initialProjects} />
      ) : (
      <div className="admin-layout">
        <aside className="admin-sidebar">
          <div className="admin-sidebar-head">
            <div><span>Conteúdo</span><strong>{articles.length} artigos</strong></div>
            <button type="button" onClick={() => { setEditor(blankArticle()); setMessage(""); }} aria-label="Novo artigo"><Plus aria-hidden="true" /></button>
          </div>
          <div className="admin-article-list">
            {articles.map((article) => (
              <button
                className={editor.id === article.id ? "admin-article active" : "admin-article"}
                type="button"
                key={article.id}
                onClick={() => { setEditor(articleToEditor(article)); setMessage(""); }}
                onContextMenu={(event) => handleArticleContextMenu(event, article)}
                title="Clique para editar · Botão direito para opções"
              >
                <span className={`status-dot ${article.status}`} />
                <span><strong>{article.title}</strong><small>{article.status === "published" ? "Publicado" : "Rascunho"}</small></span>
              </button>
            ))}
          </div>
        </aside>

        <section className="admin-editor">
          <div className="editor-head">
            <div>
              <span>{editor.id ? "Editando artigo" : "Novo artigo"}</span>
              <strong>{editor.title || "Sem título"}</strong>
            </div>
            <div className="editor-actions">
              {editor.id ? <button className="icon-button danger" type="button" onClick={() => void removeArticleById(editor.id!)} disabled={busy} aria-label="Excluir artigo"><Trash2 aria-hidden="true" /></button> : null}
              <button className="button button-primary" type="button" onClick={() => void save()} disabled={busy}><Save aria-hidden="true" /> {busy ? "Aguarde" : "Salvar"}</button>
            </div>
          </div>

          {message ? <p className="admin-message" role="status">{message}</p> : null}

          <div className="editor-grid">
            <label className="field field-wide">Título
              <input value={editor.title} onChange={(event) => updateTitle(event.target.value)} maxLength={120} />
            </label>
            <label className="field">Slug
              <input value={editor.slug} onChange={(event) => update("slug", slugify(event.target.value))} maxLength={120} />
            </label>
            <label className="field">Publicação
              <input type="datetime-local" value={editor.publishedAt} onChange={(event) => update("publishedAt", event.target.value)} />
            </label>
            <label className="field field-wide">Resumo
              <textarea className="short-textarea" value={editor.excerpt} onChange={(event) => update("excerpt", event.target.value)} maxLength={240} />
              <small>{editor.excerpt.length}/240</small>
            </label>
            <label className="field">Tags, separadas por vírgula
              <input value={editor.tags} onChange={(event) => update("tags", event.target.value)} placeholder="Next.js, Arquitetura" />
            </label>
            <div className="field">
              <label htmlFor="article-cover-url">Capa do artigo (Link ou Upload)</label>
              <div className="editor-inline-upload">
                <input id="article-cover-url" type="url" value={editor.coverImage} onChange={(event) => update("coverImage", event.target.value)} placeholder="https://" />
                <button type="button" onClick={() => coverFileInputRef.current?.click()} disabled={busy} aria-label="Enviar imagem de capa">
                  <Upload size={14} aria-hidden="true" /> Enviar
                </button>
              </div>
              <input ref={coverFileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={uploadCoverImage} hidden />
            </div>
            <div className="field field-inline">
              <label>Status
                <select value={editor.status} onChange={(event) => update("status", event.target.value as ArticleStatus)}>
                  <option value="draft">Rascunho</option>
                  <option value="published">Publicado</option>
                </select>
              </label>
              <label className="check-field"><input type="checkbox" checked={editor.featured} onChange={(event) => update("featured", event.target.checked)} /> Artigo em destaque</label>
            </div>
          </div>

          <div className="markdown-editor">
            <div className="editor-tabs">
              <div>
                <button className={editorMode === "visual" ? "active" : ""} type="button" onClick={() => setEditorMode("visual")}>Editor visual</button>
                <button className={editorMode === "preview" ? "active" : ""} type="button" onClick={() => setEditorMode("preview")}>Prévia</button>
                <button className={editorMode === "markdown" ? "active" : ""} type="button" onClick={() => setEditorMode("markdown")}>Markdown</button>
              </div>
              <span className="editor-hint">Botão direito no editor para ações rápidas</span>
            </div>

            {editorMode === "visual" && (
              <TiptapEditor
                value={editor.content}
                onChange={(md) => update("content", md)}
                onUploadImage={uploadFile}
                onStatusMessage={setMessage}
              />
            )}
            {editorMode === "preview" && (
              <div className="editor-preview"><MarkdownRenderer content={editor.content} /></div>
            )}
            {editorMode === "markdown" && (
              <textarea
                className="markdown-textarea"
                value={editor.content}
                onChange={(event) => update("content", event.target.value)}
                spellCheck="true"
              />
            )}
          </div>
        </section>
      </div>
      )}

      {contextMenu && (
        <div
          className="admin-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="admin-context-label">{"//"} {contextMenu.article.title.slice(0, 22)}</span>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setEditor(articleToEditor(contextMenu.article));
              setMessage("");
              setContextMenu(null);
            }}
          >
            <Edit3 size={14} /> Editar artigo
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              duplicateArticle(contextMenu.article);
              setContextMenu(null);
            }}
          >
            <Copy size={14} /> Duplicar como rascunho
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void toggleArticleStatus(contextMenu.article);
              setContextMenu(null);
            }}
          >
            <Eye size={14} /> {contextMenu.article.status === "published" ? "Mover para rascunho" : "Publicar agora"}
          </button>
          {contextMenu.article.status === "published" && (
            <a
              role="menuitem"
              href={`/artigos/${contextMenu.article.slug}`}
              target="_blank"
              rel="noreferrer"
              onClick={() => setContextMenu(null)}
            >
              <ExternalLink size={14} /> Abrir no site
            </a>
          )}
          <div className="admin-context-divider" />
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            onClick={() => {
              const id = contextMenu.article.id;
              setContextMenu(null);
              void removeArticleById(id);
            }}
          >
            <Trash2 size={14} /> Excluir artigo
          </button>
        </div>
      )}
    </main>
  );
}
