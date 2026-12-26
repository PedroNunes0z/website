import Image from "next/image";
import type { Project } from "@/lib/types";

const fallbackProject = {
  title: "Descontey!",
  summary: "Plataforma de cupons e promoções construída do zero.",
};

export function HeroProjectPreview({ project }: { project: Project | null }) {
  const title = project?.title ?? fallbackProject.title;
  const summary = project?.summary ?? fallbackProject.summary;

  return (
    <aside className="hero-preview" aria-label="Projeto em destaque">
      <div className="hero-preview-top">
        <span className="hero-preview-label">Projeto em destaque</span>
        <span className="hero-preview-status">
          <span className="hero-status-dot" aria-hidden="true" />
          Em produção
        </span>
      </div>

      <div className="hero-preview-media">
        {project?.image ? (
          <Image
            src={project.image}
            alt=""
            fill
            sizes="(max-width: 860px) 100vw, 560px"
          />
        ) : project ? (
          <div className="hero-preview-fallback" aria-hidden="true">
            <span>{title}</span>
          </div>
        ) : (
          <div className="hero-coupon" aria-hidden="true">
            <span className="hero-coupon-brand">Descontey!</span>
            <strong>
              cupons
              <br />
              e promoções
            </strong>
            <span className="hero-coupon-code">DESCONTEY</span>
          </div>
        )}
      </div>

      <div className="hero-preview-body">
        <div>
          <p className="hero-preview-meta">Full Stack · Performance · Dados</p>
          <h2>{title}</h2>
        </div>
        <p>{summary}</p>
      </div>

      <div className="hero-preview-footer" aria-label="Áreas de trabalho">
        <span>Frontend</span>
        <span>Backend</span>
        <span>Banco de dados</span>
      </div>
    </aside>
  );
}
