"use client";

import { Copy, Edit3, ExternalLink, Plus, Save, Star, Trash2, Upload } from "lucide-react";
import Image from "next/image";
import { ChangeEvent, MouseEvent, useEffect, useRef, useState } from "react";
import type { Project } from "@/lib/types";

interface ProjectEditor {
  id?: string;
  title: string;
  summary: string;
  url: string;
  image: string;
  featured: boolean;
}

interface ProjectContextMenu {
  x: number;
  y: number;
  project: Project;
}

const blankProject = (): ProjectEditor => ({
  title: "",
  summary: "",
  url: "",
  image: "",
  featured: false,
});

function projectToEditor(project: Project): ProjectEditor {
  return {
    id: project.id,
    title: project.title,
    summary: project.summary,
    url: project.url,
    image: project.image,
    featured: project.featured,
  };
}

export function AdminProjects({ initialProjects }: { initialProjects: Project[] }) {
  const [projects, setProjects] = useState(initialProjects);
  const [editor, setEditor] = useState<ProjectEditor>(
    initialProjects[0] ? projectToEditor(initialProjects[0]) : blankProject(),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [contextMenu, setContextMenu] = useState<ProjectContextMenu | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  function update<K extends keyof ProjectEditor>(key: K, value: ProjectEditor[K]) {
    setEditor((current) => ({ ...current, [key]: value }));
  }

  async function refreshProjects() {
    const response = await fetch("/api/admin/projects");
    if (response.ok) {
      const data = await response.json();
      setProjects(data.projects);
    }
  }

  async function save(override?: ProjectEditor) {
    const target = override ?? editor;
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/admin/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(target),
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);

    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível salvar.");
      return;
    }
    setEditor(projectToEditor(data.project));
    await refreshProjects();
    setMessage("Projeto salvo com sucesso.");
  }

  async function removeProjectById(projectId: string) {
    if (!window.confirm("Excluir este projeto de forma permanente?")) return;
    setBusy(true);
    const response = await fetch(`/api/admin/projects/${projectId}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível excluir.");
      return;
    }
    await refreshProjects();
    if (editor.id === projectId) {
      setEditor(blankProject());
    }
    setMessage("Projeto excluído.");
  }

  async function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage("Enviando foto...");
    const form = new FormData();
    form.append("file", file);
    const response = await fetch("/api/admin/upload", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    event.target.value = "";
    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível enviar a foto.");
      return;
    }
    update("image", data.url);
    setMessage("Foto enviada.");
  }

  function handleProjectContextMenu(event: MouseEvent<HTMLButtonElement>, project: Project) {
    event.preventDefault();
    const menuWidth = 210;
    const menuHeight = 220;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(12, x), y: Math.max(12, y), project });
  }

  function duplicateProject(project: Project) {
    const copy = projectToEditor(project);
    setEditor({
      ...copy,
      id: undefined,
      title: `${copy.title} (cópia)`,
      featured: false,
    });
    setMessage("Cópia criada no editor. Clique em Salvar para gravar.");
  }

  async function toggleFeatured(project: Project) {
    await save({ ...projectToEditor(project), featured: !project.featured });
  }

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-head">
          <div><span>Portfólio</span><strong>{projects.length} projetos</strong></div>
          <button type="button" onClick={() => { setEditor(blankProject()); setMessage(""); }} aria-label="Novo projeto"><Plus aria-hidden="true" /></button>
        </div>
        <div className="admin-article-list">
          {projects.map((project) => (
            <button
              className={editor.id === project.id ? "admin-article active" : "admin-article"}
              type="button"
              key={project.id}
              onClick={() => { setEditor(projectToEditor(project)); setMessage(""); }}
              onContextMenu={(event) => handleProjectContextMenu(event, project)}
              title="Clique para editar · Botão direito para opções"
            >
              <span className={project.featured ? "status-dot published" : "status-dot draft"} />
              <span><strong>{project.title}</strong><small>{project.featured ? "Principal" : "Projeto"}</small></span>
            </button>
          ))}
        </div>
      </aside>

      <section className="admin-editor">
        <div className="editor-head">
          <div>
            <span>{editor.id ? "Editando projeto" : "Novo projeto"}</span>
            <strong>{editor.title || "Sem título"}</strong>
          </div>
          <div className="editor-actions">
            {editor.id ? <button className="icon-button danger" type="button" onClick={() => void removeProjectById(editor.id!)} disabled={busy} aria-label="Excluir projeto"><Trash2 aria-hidden="true" /></button> : null}
            <button className="button button-primary" type="button" onClick={() => void save()} disabled={busy}><Save aria-hidden="true" /> {busy ? "Aguarde" : "Salvar"}</button>
          </div>
        </div>

        {message ? <p className="admin-message" role="status">{message}</p> : null}

        <div className="editor-grid">
          <label className="field field-wide">Título
            <input value={editor.title} onChange={(event) => update("title", event.target.value)} maxLength={120} />
          </label>
          <label className="field field-wide">Resumo
            <textarea className="short-textarea" value={editor.summary} onChange={(event) => update("summary", event.target.value)} maxLength={400} />
            <small>{editor.summary.length}/400</small>
          </label>
          <label className="field">URL do projeto
            <input type="url" value={editor.url} onChange={(event) => update("url", event.target.value)} placeholder="https://" />
          </label>
          <div className="field">
            <label htmlFor="project-image-url">Foto de prévia (Link ou Upload)</label>
            <div className="editor-inline-upload">
              <input id="project-image-url" type="url" value={editor.image} onChange={(event) => update("image", event.target.value)} placeholder="https://" />
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy} aria-label="Enviar foto de prévia">
                <Upload size={14} aria-hidden="true" /> Enviar
              </button>
            </div>
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={uploadImage} hidden />
          </div>
          <div className="field field-inline">
            <label className="check-field"><input type="checkbox" checked={editor.featured} onChange={(event) => update("featured", event.target.checked)} /> <Star size={14} aria-hidden="true" /> Projeto principal (tela inicial)</label>
          </div>
          {editor.image ? <Image className="project-editor-preview" src={editor.image} alt="Prévia do projeto" width={800} height={450} /> : null}
        </div>
      </section>

      {contextMenu && (
        <div
          className="admin-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="admin-context-label">{"//"} {contextMenu.project.title.slice(0, 22)}</span>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setEditor(projectToEditor(contextMenu.project));
              setMessage("");
              setContextMenu(null);
            }}
          >
            <Edit3 size={14} /> Editar projeto
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              duplicateProject(contextMenu.project);
              setContextMenu(null);
            }}
          >
            <Copy size={14} /> Duplicar projeto
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void toggleFeatured(contextMenu.project);
              setContextMenu(null);
            }}
          >
            <Star size={14} /> {contextMenu.project.featured ? "Remover destaque" : "Definir como principal"}
          </button>
          {contextMenu.project.url && (
            <a
              role="menuitem"
              href={contextMenu.project.url}
              target="_blank"
              rel="noreferrer"
              onClick={() => setContextMenu(null)}
            >
              <ExternalLink size={14} /> Abrir projeto
            </a>
          )}
          <div className="admin-context-divider" />
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            onClick={() => {
              const id = contextMenu.project.id;
              setContextMenu(null);
              void removeProjectById(id);
            }}
          >
            <Trash2 size={14} /> Excluir projeto
          </button>
        </div>
      )}
    </div>
  );
}
