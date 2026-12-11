import { ArrowDownRight, ArrowRight, ArrowUpRight, Braces, CloudCog, DatabaseZap, Gauge, Layers3, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { FaAws, FaJava, FaNodeJs } from "react-icons/fa";
import {
  SiJsonwebtokens,
  SiNextdotjs,
  SiPostgresql,
  SiPwa,
  SiReact,
  SiRedis,
  SiSpringboot,
  SiTypescript,
  SiVercel,
} from "react-icons/si";
import { ArticleCard } from "@/components/article-card";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { SectionHeading } from "@/components/section-heading";
import { AsciiField } from "@/components/ascii-field";
import GradientASCII from "@/components/GradientASCII";
import { getArticles } from "@/lib/articles";
import { getFeaturedProject } from "@/lib/projects";

const stack = [
  { label: "Java", icon: FaJava },
  { label: "Spring Boot", icon: SiSpringboot },
  { label: "TypeScript", icon: SiTypescript },
  { label: "React", icon: SiReact },
  { label: "Next.js", icon: SiNextdotjs },
  { label: "PostgreSQL", icon: SiPostgresql },
];

const capabilities = [
  {
    icon: Braces,
    number: "01",
    title: "Frontend",
    text: "Interfaces acessíveis, responsivas e orientadas à performance com React, Next.js e TypeScript.",
    items: [
      { label: "React", icon: SiReact },
      { label: "Next.js", icon: SiNextdotjs },
      { label: "TypeScript", icon: SiTypescript },
      { label: "PWA", icon: SiPwa },
    ],
  },
  {
    icon: Layers3,
    number: "02",
    title: "Backend",
    text: "APIs e regras de negócio sólidas, com autenticação, observabilidade e contratos bem definidos.",
    items: [
      { label: "Java", icon: FaJava },
      { label: "Spring Boot", icon: SiSpringboot },
      { label: "Node.js", icon: FaNodeJs },
      { label: "JWT", icon: SiJsonwebtokens },
    ],
  },
  {
    icon: DatabaseZap,
    number: "03",
    title: "Dados & Cloud",
    text: "Persistência e infraestrutura pensadas para disponibilidade, custo e crescimento sustentável.",
    items: [
      { label: "PostgreSQL", icon: SiPostgresql },
      { label: "Redis", icon: SiRedis },
      { label: "AWS", icon: FaAws },
      { label: "Vercel", icon: SiVercel },
    ],
  },
];

export const dynamic = "force-dynamic";

export default async function Home() {
  const articles = (await getArticles()).slice(0, 3);
  const featuredProject = await getFeaturedProject();

  return (
    <>
      <Header />
      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-bg" aria-hidden="true">
            <AsciiField shape="rise" cellSize={13} scale={1.6} density={0.95} glyphOpacity={0.58} scrambleRadius={0.22} clickEffect="wave" speed={0.7} flow={0.55} />
          </div>
          <div className="shell hero-inner">
            <div className="hero-copy">
              <h1 id="hero-title">
                Software com
                <strong>engenharia, clareza</strong>
                e escala
              </h1>
              <p className="hero-intro">
                Eu sou Pedro Nunes. Transformo desafios complexos em produtos digitais rápidos,
                seguros e fáceis de evoluir.
              </p>
              <div className="hero-actions">
                <a className="button button-primary" href="#projetos">
                  Explorar trabalho <ArrowDownRight aria-hidden="true" />
                </a>
                <a className="text-link" href="https://github.com/PedroNunes0z" target="_blank" rel="noreferrer">
                  GitHub <ArrowUpRight aria-hidden="true" />
                </a>
              </div>
            </div>
            <div className="hero-ascii-panel" aria-hidden="true">
              <GradientASCII
                colors={["#78350f", "#f59e0b", "#ffffff"]}
                shape="eclipse"
                characters=" 01"
                cellSize={15}
                density={0.8}
                glyphOpacity={0.85}
                glow={0.2}
                depthOfField={0}
                flicker={0.2}
                softness={0.5}
                scale={0.75}
                flow={0.5}
                speed={1}
                gradientOpacity={0.9}
                grain={0.08}
                variation={7}
                mouseInteraction
                scrambleRadius={0.1}
                clickEffect="wave"
                intro
                lightMode={false}
              />
            </div>
          </div>
          <div className="hero-index" aria-hidden="true">
            <span>01</span>
            <span>/</span>
            <span>05</span>
          </div>
        </section>

        <section className="stack-band" id="skills" aria-label="Principais tecnologias">
          <div className="marquee shell">
            {stack.map(({ label, icon: Logo }) => (
              <span key={label}><Logo aria-hidden="true" /> {label}</span>
            ))}
          </div>
        </section>

        <section className="section shell capabilities" aria-labelledby="skills-title">
          <SectionHeading
            index="02"
            title="Do conceito à produção"
            description="Engenharia aplicada em todas as camadas para construir produtos coerentes, rápidos e sustentáveis."
          />
          <div className="capability-grid">
            {capabilities.map(({ icon: Icon, number, title, text, items }) => (
              <article className="capability-card" key={title}>
                <div className="capability-top">
                  <Icon aria-hidden="true" />
                  <span>{number}</span>
                </div>
                <h3>{title}</h3>
                <p>{text}</p>
                <div className="tag-row">
                  {items.map(({ label, icon: Logo }) => (
                    <span key={label}><Logo aria-hidden="true" /> {label}</span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="section impact-section" id="projetos" aria-labelledby="impact-title">
          <div className="shell">
            <SectionHeading
              index="03"
              title="Complexidade convertida em resultado"
            />
            {featuredProject ? (
              <article className="featured-project">
                {featuredProject.image ? <Image className="featured-project-img" src={featuredProject.image} alt="" fill sizes="(max-width: 860px) 100vw, 1180px" /> : null}
                <div className="featured-project-body">
                  <span className="featured-project-tag">Projeto principal</span>
                  <h3>{featuredProject.title}</h3>
                  <p>{featuredProject.summary}</p>
                  {featuredProject.url ? (
                    <a href={featuredProject.url} target="_blank" rel="noreferrer">Visitar projeto <ArrowUpRight aria-hidden="true" /></a>
                  ) : null}
                </div>
              </article>
            ) : null}
            <div className="impact-grid">
              <div className="impact-story">
                <p className="impact-label split-row"><span>Descontey!</span><span>2025</span><span>presente</span></p>
                <h3 id="impact-title">Infraestrutura preparada para milhares de decisões simultâneas.</h3>
                <p>
                  Liderança técnica e desenvolvimento full stack de uma plataforma de cupons,
                  conteúdo e automação, com foco em escala, custo e velocidade percebida.
                </p>
                <div className="impact-pillars">
                  <span><Gauge aria-hidden="true" /> Performance</span>
                  <span><CloudCog aria-hidden="true" /> Cloud</span>
                  <span><ShieldCheck aria-hidden="true" /> Confiabilidade</span>
                </div>
              </div>
              <div className="metric-grid">
                <div><strong>30K</strong><span>usuários simultâneos considerados na arquitetura</span></div>
                <div><strong>75%</strong><span>de redução no tempo de resposta de consultas</span></div>
                <div><strong>95+</strong><span>em auditorias Lighthouse de performance</span></div>
                <div><strong>2026</strong><span>conclusão prevista em Sistemas para Internet</span></div>
              </div>
            </div>
          </div>
        </section>

        <section className="section shell about-section" id="sobre" aria-labelledby="about-title">
          <SectionHeading index="04" title="Construir bem é pensar além do código" />
          <div className="about-grid">
            <div className="about-code" aria-hidden="true">
              <div className="code-toolbar"><span /><span /><span /><em>PedroNunes.java</em></div>
              <pre><code><span className="code-keyword">public class</span>{" "}<span className="code-type">PedroNunes</span>{" {\n\n  "}<span className="code-keyword">private final</span>{" String role =\n    "}<span className="code-string">&quot;Full Stack Developer&quot;</span>{";\n\n  "}<span className="code-keyword">private final boolean</span>{" alwaysLearning =\n    "}<span className="code-value">true</span>{";\n}"}</code></pre>
            </div>
            <div className="about-copy">
              <p className="about-lead" id="about-title">
                Sou desenvolvedor Full Stack, pesquisador PIBITI e estudante de Sistemas para Internet no IF Sudeste MG.
              </p>
              <p>
                Trabalho entre arquitetura, backend e experiências web modernas. Minha prática combina engenharia de software,
                decisões orientadas por dados e atenção aos detalhes que tornam um produto confiável para quem usa e sustentável para quem mantém.
              </p>
              <p>
                Atualmente também atuo como Software Engineer e Project Lead na Descontey!, conectando visão de produto, performance e infraestrutura.
              </p>
              <a className="text-link" href="mailto:contato.pedronunes.dev@gmail.com">
                Iniciar uma conversa <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        <section className="section articles-section" id="artigos" aria-labelledby="articles-title">
          <div className="shell">
            <SectionHeading
              index="05"
              title="Notas sobre engenharia e produto"
              description="Experimentos, decisões e aprendizados compartilhados de forma direta."
            />
            <div className="article-grid">
              {articles.map((article, index) => <ArticleCard article={article} index={index} key={article.id} />)}
            </div>
            <div className="section-action">
              <Link href="/artigos" className="button button-secondary">Ver todos os artigos <ArrowRight aria-hidden="true" /></Link>
            </div>
          </div>
        </section>

        <section className="contact-section">
          <div className="shell contact-inner">
            <p>Tem um desafio interessante?</p>
            <h2>Vamos construir algo que permaneça relevante</h2>
            <a className="button contact-button" href="mailto:contato.pedronunes.dev@gmail.com">
              contato.pedronunes.dev@gmail.com <ArrowUpRight aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
