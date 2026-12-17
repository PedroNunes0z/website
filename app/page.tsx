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
import { AsciiGalaxy } from "@/components/ascii-galaxy";
import { getArticles } from "@/lib/articles";
import { getFeaturedProject } from "@/lib/projects";

const stack = [
  { label: "Java", icon: FaJava },
  { label: "Spring Boot", icon: SiSpringboot },
  { label: "Node.js", icon: FaNodeJs },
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
    text: "Interfaces responsivas em React, Next.js, Astro e TypeScript, com atenção a acessibilidade e Core Web Vitals.",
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
    text: "APIs REST, autenticação e regras de negócio em Java com Spring, Node.js e Python.",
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
    text: "PostgreSQL, MongoDB e cache em Redis, com deploy na Vercel e AWS.",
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
                Desenvolvedor
                <strong>Full Stack</strong>
                e pesquisador PIBITI
              </h1>
              <p className="hero-intro">
                Sou Pedro Nunes, bolsista PIBITI/PIBIC no IF Sudeste MG e estudante de Sistemas
                para Internet. Lidero o desenvolvimento da Descontey!, plataforma de cupons com
                foco em performance e banco de dados.
              </p>
              <div className="hero-actions">
                <a className="button button-primary" href="#projetos">
                  Ver projetos <ArrowDownRight aria-hidden="true" />
                </a>
                <a className="text-link" href="https://github.com/PedroNunes0z" target="_blank" rel="noreferrer">
                  GitHub <ArrowUpRight aria-hidden="true" />
                </a>
              </div>
            </div>
            <div className="hero-ascii-panel" aria-hidden="true">
              <AsciiGalaxy className="hero-galaxy" scrollInteractive />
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
            title="Front-end, back-end e dados"
            description="Trabalho nas três camadas de uma aplicação web, da interface ao banco de dados."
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
              title="O que já coloquei em produção"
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
                <p className="impact-label split-row"><span>Descontey!</span><span>2025 a 2026</span></p>
                <h3 id="impact-title">Plataforma de cupons e promoções preparada para 30 mil usuários simultâneos.</h3>
                <p>
                  Sou líder de projeto e desenvolvedor Full Stack na Descontey!. Migrei o front-end
                  para Astro, adicionei índices no banco e cache com Upstash Redis e construí o painel
                  administrativo usado para gerenciar milhares de publicações.
                </p>
                <div className="impact-pillars">
                  <span><Gauge aria-hidden="true" /> Performance</span>
                  <span><CloudCog aria-hidden="true" /> Cache e banco</span>
                  <span><ShieldCheck aria-hidden="true" /> SEO e acessibilidade</span>
                </div>
              </div>
              <div className="metric-grid">
                <div><strong>30 mil</strong><span>usuários simultâneos considerados na arquitetura</span></div>
                <div><strong>500 ms</strong><span>de resposta nas consultas, contra 1,2 s antes dos índices e do cache</span></div>
                <div><strong>100</strong><span>em SEO no Lighthouse, com 96 em acessibilidade</span></div>
                <div><strong>2027</strong><span>previsão de conclusão em Sistemas para Internet</span></div>
              </div>
            </div>
          </div>
        </section>

        <section className="section shell about-section" id="sobre" aria-labelledby="about-title">
          <SectionHeading index="04" title="Sobre mim" />
          <div className="about-grid">
            <div className="about-code" aria-hidden="true">
              <div className="code-toolbar"><span /><span /><span /><em>PedroNunes.java</em></div>
              <pre><code><span className="code-keyword">public class</span>{" "}<span className="code-type">PedroNunes</span>{" {\n\n  "}<span className="code-keyword">private final</span>{" String role =\n    "}<span className="code-string">&quot;Full Stack Developer&quot;</span>{";\n\n  "}<span className="code-keyword">private final</span>{" String curso =\n    "}<span className="code-string">&quot;Sistemas para Internet&quot;</span>{";\n\n  "}<span className="code-keyword">private final boolean</span>{" pibiti =\n    "}<span className="code-value">true</span>{";\n}"}</code></pre>
            </div>
            <div className="about-copy">
              <p className="about-lead" id="about-title">
                Sou desenvolvedor Full Stack e bolsista PIBITI/PIBIC no IF Sudeste MG, onde curso Sistemas para Internet.
              </p>
              <p>
                Minha stack principal é React, Node.js, Java com Spring e PostgreSQL. No IF Sudeste MG
                desenvolvo uma PWA de acompanhamento nutricional, com senha em hash, login com Google
                OAuth, interface responsiva e algoritmos que identificam padrões de consumo.
              </p>
              <p>
                Na Descontey!, atuo como líder de projeto e desenvolvedor Full Stack. Também contribuo
                com o Open Winlin, um editor de texto open source para Windows e Linux feito com Tauri,
                Rust e Svelte.
              </p>
              <a className="text-link" href="mailto:contato.pedronunes.dev@gmail.com">
                Falar comigo <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
          <div className="resume-grid">
            <div className="resume-col">
              <h3>Experiência</h3>
              <div className="resume-item">
                <strong>Descontey!</strong>
                <span>Desenvolvedor Full Stack e líder de projeto, 2025 a 2026</span>
                <p>
                  Plataforma de cupons e promoções. Migração para Astro, cache com Upstash Redis,
                  otimização de consultas e painel administrativo.
                </p>
              </div>
              <div className="resume-item">
                <strong>IF Sudeste MG</strong>
                <span>Bolsista PIBITI e PIBIC, 2025 a 2026</span>
                <p>
                  PWA de acompanhamento nutricional com React, Tailwind, Node.js, PostgreSQL,
                  autenticação com hash e Google OAuth.
                </p>
              </div>
              <div className="resume-item">
                <strong><a href="https://github.com/PedroNunes0z/open-winlin-prompt" target="_blank" rel="noreferrer">Open Winlin</a></strong>
                <span>Projeto open source</span>
                <p>
                  Editor de texto nativo para Windows e Linux feito com Tauri, Rust e Svelte,
                  com baixo consumo de memória.
                </p>
              </div>
            </div>
            <div className="resume-col">
              <h3>Formação</h3>
              <div className="resume-item">
                <strong>Sistemas para Internet</strong>
                <span>IF Sudeste MG, previsão de conclusão em dezembro de 2027</span>
              </div>
              <div className="resume-item">
                <strong>Técnico em Redes de Computadores</strong>
                <span>Instituto Premium, concluído em junho de 2026</span>
              </div>
              <div className="resume-item">
                <strong>Inglês</strong>
                <span>Nível B2</span>
              </div>
            </div>
            <div className="resume-col">
              <h3>Certificações</h3>
              <ul className="resume-list">
                <li><strong>University of Helsinki:</strong> Java Programming MOOC I e II, Full Stack Web Development</li>
                <li><strong>Udemy:</strong> Java POO, Design Patterns e SOLID</li>
                <li>
                  <strong>Cisco NetAcademy:</strong> CCNA, Linux Unhatched, IT Support Essentials,
                  JavaScript Essentials 1 e 2, Python Essentials 1 e 2 e English for IT 1 e 2
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section className="section articles-section" id="artigos" aria-labelledby="articles-title">
          <div className="shell">
            <SectionHeading
              index="05"
              title="Últimos artigos"
              description="Escrevo sobre arquitetura, banco de dados, cache e o dia a dia de desenvolver software."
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
            <p>Estágio em desenvolvimento e novos projetos</p>
            <h2>Vamos conversar sobre o seu projeto</h2>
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
