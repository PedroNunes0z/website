"use client";

import { Plus, Save, Star, Trash2, Upload } from "lucide-react";
import Image from "next/image";
import { ChangeEvent, useRef, useState } from "react";
import type { Project } from "@/lib/types";

interface ProjectEditor {
  id?: string;
  title: string;
  summary: string;
  url: string;
  image: string;
  featured: boolean;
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  async function save() {
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/admin/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editor),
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

  async function remove() {
    if (!editor.id || !window.confirm("Excluir este projeto de forma permanente?")) return;
    setBusy(true);
    const response = await fetch(`/api/admin/projects/${editor.id}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(data.error ?? "Não foi possível excluir.");
      return;
    }
    await refreshProjects();
    setEditor(blankProject());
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
            {editor.id ? <button className="icon-button danger" type="button" onClick={remove} disabled={busy} aria-label="Excluir projeto"><Trash2 aria-hidden="true" /></button> : null}
            <button className="button button-primary" type="button" onClick={save} disabled={busy}><Save aria-hidden="true" /> {busy ? "Aguarde" : "Salvar"}</button>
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
            <label className="field-label" htmlFor="project-image-url">Foto de prévia (URL)</label>
            <div className="editor-video-input" style={{ padding: 0, border: 0, background: "none" }}>
              <input id="project-image-url" type="url" value={editor.image} onChange={(event) => update("image", event.target.value)} placeholder="https://" />
              <button type="button" onClick={() => fileInputRef.current?.click()} aria-label="Enviar foto de prévia"><Upload aria-hidden="true" /> Enviar</button>
            </div>
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={uploadImage} hidden />
          </div>
          <div className="field field-inline">
            <label className="check-field"><input type="checkbox" checked={editor.featured} onChange={(event) => update("featured", event.target.checked)} /> <Star size={14} aria-hidden="true" /> Projeto principal (tela inicial)</label>
          </div>
          {editor.image ? <Image className="project-editor-preview" src={editor.image} alt="Prévia do projeto" width={800} height={450} /> : null}
        </div>
      </section>
    </div>
  );
}
