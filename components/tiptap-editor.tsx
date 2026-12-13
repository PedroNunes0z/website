"use client";

import ImageExtension from "@tiptap/extension-image";
import LinkExtension from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Code,
  Code2,
  Eraser,
  FileImage,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Trash2,
  Undo2,
  Upload,
  Video,
} from "lucide-react";
import { marked } from "marked";
import { ChangeEvent, MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import TurndownService from "turndown";
import { getYouTubeEmbedUrl } from "@/lib/youtube";

interface TiptapEditorProps {
  value: string;
  onChange: (markdown: string) => void;
  onUploadImage: (file: File) => Promise<string | null>;
  onStatusMessage?: (message: string) => void;
  placeholder?: string;
}

interface EditorContextMenu {
  x: number;
  y: number;
  onImage: boolean;
}

function createTurndown() {
  const td = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
  });

  // Preserva links especiais com title ("youtube", "button")
  td.addRule("titledLink", {
    filter: (node) => node.nodeName === "A" && Boolean(node.getAttribute("href")),
    replacement: (content, node) => {
      const el = node as HTMLAnchorElement;
      const href = el.getAttribute("href") ?? "";
      const title = el.getAttribute("title");
      const label = content || href;
      if (title) return `[${label}](${href} "${title.replace(/"/g, '\\"')}")`;
      return `[${label}](${href})`;
    },
  });

  td.addRule("fencedCodeWithLang", {
    filter: (node) => node.nodeName === "PRE" && node.firstChild?.nodeName === "CODE",
    replacement: (_content, node) => {
      const code = node.firstChild as HTMLElement;
      const className = code.getAttribute("class") ?? "";
      const lang = className.match(/language-([\w-]+)/)?.[1] ?? "";
      const text = (code.textContent ?? "").replace(/\n$/, "");
      return `\n\`\`\`${lang}\n${text}\n\`\`\`\n`;
    },
  });

  return td;
}

function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return "";
  return marked.parse(markdown, { async: false, gfm: true, breaks: false }) as string;
}

export function TiptapEditor({
  value,
  onChange,
  onUploadImage,
  onStatusMessage,
  placeholder = "Escreva seu artigo aqui... Use a barra acima ou clique com o botão direito para mais opções.",
}: TiptapEditorProps) {
  const turndown = useMemo(() => createTurndown(), []);
  const lastMarkdownRef = useRef(value);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [panel, setPanel] = useState<"none" | "image" | "link" | "video">("none");
  const [imageTab, setImageTab] = useState<"link" | "upload">("link");
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const [uploading, setUploading] = useState(false);

  const [linkUrl, setLinkUrl] = useState("");
  const [linkText, setLinkText] = useState("");
  const [linkAsButton, setLinkAsButton] = useState(false);

  const [videoUrl, setVideoUrl] = useState("");
  const [contextMenu, setContextMenu] = useState<EditorContextMenu | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      ImageExtension.configure({
        inline: false,
        allowBase64: false,
      }),
      LinkExtension.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: "noreferrer",
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: markdownToHtml(value),
    onUpdate: ({ editor: instance }) => {
      const md = turndown.turndown(instance.getHTML()).trim();
      lastMarkdownRef.current = md;
      onChange(md);
    },
    editorProps: {
      attributes: {
        class: "tiptap-prose",
        spellcheck: "true",
      },
    },
  });

  // Sincroniza quando o usuário troca de artigo ou edita na aba Markdown
  useEffect(() => {
    if (!editor) return;
    if (value === lastMarkdownRef.current) return;
    lastMarkdownRef.current = value;
    editor.commands.setContent(markdownToHtml(value), { emitUpdate: false });
  }, [editor, value]);

  // Fecha o menu de contexto ao clicar fora, pressionar Escape ou rolar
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

  function openPanel(next: "image" | "link" | "video") {
    setPanel((current) => (current === next ? "none" : next));
    if (next === "link" && editor) {
      const attrs = editor.getAttributes("link");
      setLinkUrl(typeof attrs.href === "string" ? attrs.href : "");
      setLinkText("");
      setLinkAsButton(attrs.title === "button");
    }
  }

  function insertImageByUrl() {
    if (!editor) return;
    const url = imageUrl.trim();
    if (!url || !URL.canParse(url)) {
      onStatusMessage?.("Informe uma URL válida para a imagem.");
      return;
    }
    editor.chain().focus().setImage({ src: url, alt: imageAlt.trim() || "Imagem do artigo" }).run();
    setImageUrl("");
    setImageAlt("");
    setPanel("none");
    onStatusMessage?.("Imagem inserida no artigo.");
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !editor) return;
    setUploading(true);
    const url = await onUploadImage(file);
    setUploading(false);
    if (!url) return;
    editor.chain().focus().setImage({ src: url, alt: imageAlt.trim() || file.name.replace(/\.[^.]+$/, "") }).run();
    setImageAlt("");
    setPanel("none");
  }

  function insertLink() {
    if (!editor) return;
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().unsetLink().run();
      setPanel("none");
      return;
    }
    if (!URL.canParse(url)) {
      onStatusMessage?.("Informe uma URL válida para o link.");
      return;
    }
    const { from, to } = editor.state.selection;
    const hasSelection = to > from;
    const titleAttr = linkAsButton ? "button" : undefined;

    if (hasSelection) {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: url, ...(titleAttr ? { title: titleAttr } : {}) })
        .run();
    } else {
      const label = linkText.trim() || url;
      const safeTitle = titleAttr ? ` title="${titleAttr}"` : "";
      editor.chain().focus().insertContent(`<a href="${url}"${safeTitle}>${label}</a>`).run();
    }
    setLinkUrl("");
    setLinkText("");
    setLinkAsButton(false);
    setPanel("none");
  }

  function insertVideo() {
    if (!editor) return;
    const url = videoUrl.trim();
    if (!getYouTubeEmbedUrl(url)) {
      onStatusMessage?.("Informe uma URL válida de vídeo do YouTube.");
      return;
    }
    editor.chain().focus().insertContent(`<p><a href="${url}" title="youtube">Vídeo do YouTube</a></p>`).run();
    setVideoUrl("");
    setPanel("none");
    onStatusMessage?.("Vídeo do YouTube inserido no artigo.");
  }

  function handleContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (!editor) return;
    event.preventDefault();
    const target = event.target as HTMLElement | null;
    const onImage = Boolean(target?.closest("img"));
    const menuWidth = 220;
    const menuHeight = 320;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(12, x), y: Math.max(12, y), onImage });
  }

  function deleteCurrentBlock() {
    if (!editor) return;
    const { state } = editor;
    const { selection } = state;
    if (!selection.empty) {
      editor.chain().focus().deleteSelection().run();
      return;
    }
    const { $from } = selection;
    const depth = $from.depth > 0 ? 1 : 0;
    if (depth === 0) return;
    const from = $from.before(depth);
    const to = $from.after(depth);
    editor.chain().focus().deleteRange({ from, to }).run();
  }

  function editImageAlt() {
    if (!editor) return;
    const attrs = editor.getAttributes("image");
    const nextAlt = window.prompt("Descrição (alt) da imagem:", typeof attrs.alt === "string" ? attrs.alt : "");
    if (nextAlt === null) return;
    editor.chain().focus().updateAttributes("image", { alt: nextAlt }).run();
  }

  return (
    <div className="tiptap-wrap">
      <div className="tiptap-toolbar" role="toolbar" aria-label="Formatação do artigo">
        <button type="button" title="Título H2" aria-label="Título H2" className={editor?.isActive("heading", { level: 2 }) ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={15} /></button>
        <button type="button" title="Subtítulo H3" aria-label="Subtítulo H3" className={editor?.isActive("heading", { level: 3 }) ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}><Heading3 size={15} /></button>
        <span className="tiptap-sep" aria-hidden="true" />
        <button type="button" title="Negrito" aria-label="Negrito" className={editor?.isActive("bold") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={15} /></button>
        <button type="button" title="Itálico" aria-label="Itálico" className={editor?.isActive("italic") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={15} /></button>
        <button type="button" title="Tachado" aria-label="Tachado" className={editor?.isActive("strike") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleStrike().run()}><Strikethrough size={15} /></button>
        <button type="button" title="Código inline" aria-label="Código inline" className={editor?.isActive("code") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleCode().run()}><Code size={15} /></button>
        <span className="tiptap-sep" aria-hidden="true" />
        <button type="button" title="Lista com marcadores" aria-label="Lista com marcadores" className={editor?.isActive("bulletList") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={15} /></button>
        <button type="button" title="Lista numerada" aria-label="Lista numerada" className={editor?.isActive("orderedList") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={15} /></button>
        <button type="button" title="Citação" aria-label="Citação" className={editor?.isActive("blockquote") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleBlockquote().run()}><Quote size={15} /></button>
        <button type="button" title="Bloco de código" aria-label="Bloco de código" className={editor?.isActive("codeBlock") ? "is-active" : ""} onClick={() => editor?.chain().focus().toggleCodeBlock().run()}><Code2 size={15} /></button>
        <button type="button" title="Linha divisória" aria-label="Linha divisória" onClick={() => editor?.chain().focus().setHorizontalRule().run()}><Minus size={15} /></button>
        <span className="tiptap-sep" aria-hidden="true" />
        <button type="button" title="Inserir link ou botão" aria-label="Inserir link ou botão" className={panel === "link" || editor?.isActive("link") ? "is-active" : ""} onClick={() => openPanel("link")}><Link2 size={15} /></button>
        <button type="button" title="Inserir imagem (Link ou Upload)" aria-label="Inserir imagem (Link ou Upload)" className={panel === "image" ? "is-active" : ""} onClick={() => openPanel("image")}><FileImage size={15} /></button>
        <button type="button" title="Vídeo do YouTube" aria-label="Vídeo do YouTube" className={panel === "video" ? "is-active" : ""} onClick={() => openPanel("video")}><Video size={15} /></button>
        <span className="tiptap-sep" aria-hidden="true" />
        <button type="button" title="Desfazer" aria-label="Desfazer" disabled={!editor?.can().undo()} onClick={() => editor?.chain().focus().undo().run()}><Undo2 size={15} /></button>
        <button type="button" title="Refazer" aria-label="Refazer" disabled={!editor?.can().redo()} onClick={() => editor?.chain().focus().redo().run()}><Redo2 size={15} /></button>
      </div>

      {panel === "image" && (
        <div className="editor-subpanel">
          <div className="editor-subpanel-tabs">
            <button type="button" className={imageTab === "link" ? "is-active" : ""} onClick={() => setImageTab("link")}>
              <Link2 size={13} /> Via link (URL)
            </button>
            <button type="button" className={imageTab === "upload" ? "is-active" : ""} onClick={() => setImageTab("upload")}>
              <Upload size={13} /> Fazer upload
            </button>
          </div>
          {imageTab === "link" ? (
            <div className="editor-subpanel-row">
              <input
                type="url"
                value={imageUrl}
                onChange={(event) => setImageUrl(event.target.value)}
                placeholder="https://exemplo.com/imagem.jpg"
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    insertImageByUrl();
                  }
                }}
              />
              <input
                type="text"
                value={imageAlt}
                onChange={(event) => setImageAlt(event.target.value)}
                placeholder="Texto alternativo (opcional)"
              />
              <button type="button" className="editor-subpanel-cta" onClick={insertImageByUrl}>
                Inserir imagem
              </button>
            </div>
          ) : (
            <div className="editor-subpanel-row">
              <input
                type="text"
                value={imageAlt}
                onChange={(event) => setImageAlt(event.target.value)}
                placeholder="Descrição da imagem (opcional)"
              />
              <button
                type="button"
                className="editor-subpanel-cta"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} /> {uploading ? "Enviando…" : "Escolher arquivo"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleImageUpload}
                hidden
              />
            </div>
          )}
        </div>
      )}

      {panel === "link" && (
        <div className="editor-subpanel">
          <div className="editor-subpanel-row">
            <input
              type="url"
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="https://..."
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  insertLink();
                }
              }}
            />
            <input
              type="text"
              value={linkText}
              onChange={(event) => setLinkText(event.target.value)}
              placeholder="Texto do link (se nada selecionado)"
            />
            <label className="editor-subpanel-check">
              <input type="checkbox" checked={linkAsButton} onChange={(event) => setLinkAsButton(event.target.checked)} />
              Estilo botão
            </label>
            <button type="button" className="editor-subpanel-cta" onClick={insertLink}>
              Aplicar
            </button>
          </div>
        </div>
      )}

      {panel === "video" && (
        <div className="editor-subpanel">
          <div className="editor-subpanel-row">
            <input
              type="url"
              value={videoUrl}
              onChange={(event) => setVideoUrl(event.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  insertVideo();
                }
              }}
            />
            <button type="button" className="editor-subpanel-cta" onClick={insertVideo}>
              Inserir vídeo
            </button>
          </div>
        </div>
      )}

      <div className="tiptap-surface" onContextMenu={handleContextMenu}>
        <EditorContent editor={editor} />
      </div>

      {contextMenu && (
        <div
          className="admin-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="admin-context-label">{"//"} Editar bloco</span>
          {contextMenu.onImage ? (
            <>
              <button type="button" role="menuitem" onClick={() => { editImageAlt(); setContextMenu(null); }}>
                <FileImage size={14} /> Editar descrição da imagem
              </button>
              <button type="button" role="menuitem" className="is-danger" onClick={() => { deleteCurrentBlock(); setContextMenu(null); }}>
                <Trash2 size={14} /> Excluir imagem
              </button>
            </>
          ) : (
            <>
              <button type="button" role="menuitem" onClick={() => { editor?.chain().focus().toggleBold().run(); setContextMenu(null); }}>
                <Bold size={14} /> Negrito
              </button>
              <button type="button" role="menuitem" onClick={() => { editor?.chain().focus().toggleItalic().run(); setContextMenu(null); }}>
                <Italic size={14} /> Itálico
              </button>
              <button type="button" role="menuitem" onClick={() => { editor?.chain().focus().toggleHeading({ level: 2 }).run(); setContextMenu(null); }}>
                <Heading2 size={14} /> Título (H2)
              </button>
              <button type="button" role="menuitem" onClick={() => { editor?.chain().focus().toggleBlockquote().run(); setContextMenu(null); }}>
                <Quote size={14} /> Citação
              </button>
              <div className="admin-context-divider" />
              <button type="button" role="menuitem" onClick={() => { openPanel("link"); setContextMenu(null); }}>
                <Link2 size={14} /> Inserir / editar link
              </button>
              <button type="button" role="menuitem" onClick={() => { setImageTab("link"); openPanel("image"); setContextMenu(null); }}>
                <FileImage size={14} /> Inserir imagem (Link / Upload)
              </button>
              <div className="admin-context-divider" />
              <button type="button" role="menuitem" onClick={() => { editor?.chain().focus().unsetAllMarks().clearNodes().run(); setContextMenu(null); }}>
                <Eraser size={14} /> Limpar formatação
              </button>
              <button type="button" role="menuitem" className="is-danger" onClick={() => { deleteCurrentBlock(); setContextMenu(null); }}>
                <Trash2 size={14} /> Excluir bloco
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
