import type { Metadata } from "next";
import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { getProjects } from "@/lib/projects";

export const metadata: Metadata = {
  title: "Projetos",
  description: "Projetos de Pedro Nunes, com foco em desenvolvimento web, performance e banco de dados.",
};

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const projects = await getProjects();

  return (
    <>
      <Header />
      <main className="inner-page">
        <section className="page-hero shell">
          <div className="section-kicker"><span>03</span><span>Projetos</span></div>
          <h1>Projetos em produção</h1>
          <p>Coisas que construí e coloquei no ar, com o contexto e as tecnologias de cada uma.</p>
        </section>
        <section className="shell article-list-section" aria-label="Todos os projetos">
          <div className="project-grid">
            {projects.map((project, index) => (
              <article className="project-card" key={project.id}>
                <div className="project-card-media">
                  {project.image ? (
                    <Image className="project-card-img" src={project.image} alt="" fill sizes="(max-width: 860px) 100vw, 50vw" />
                  ) : (
                    <div className="project-card-fallback" aria-hidden="true">{String(index + 1).padStart(2, "0")}</div>
                  )}
                  {project.featured ? <span className="project-tag">Principal</span> : null}
                </div>
                <div className="project-card-body">
                  <h2>{project.title}</h2>
                  <p>{project.summary}</p>
                  {project.url ? (
                    <a href={project.url} target="_blank" rel="noreferrer">Visitar projeto <ArrowUpRight aria-hidden="true" /></a>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
          {projects.length === 0 ? <p className="empty-state">Nenhum projeto publicado ainda.</p> : null}
        </section>
      </main>
      <Footer />
    </>
  );
}
