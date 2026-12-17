import type { Metadata } from "next";
import { ArrowUpRight, Goal } from "lucide-react";
import Link from "next/link";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";

export const metadata: Metadata = {
  title: "Games | Pedro Nunes",
  description: "FutBR: futebol de arena 2D contra bots ou em salas públicas online.",
};

export default function GamesPage() {
  return (
    <>
      <Header />
      <main className="games-page shell">
        <div className="games-intro">
          <h1>Jogos para jogar no navegador</h1>
          <p>FutBR é um futebol de arena em 2D. Jogue contra bots com dificuldade ajustável ou entre em salas públicas online.</p>
        </div>
        <div className="games-grid">
          <Link className="game-card" href="/futbr">
            <div className="game-card-top"><span>01 / 01</span><ArrowUpRight aria-hidden="true" /></div>
            <div className="game-card-icon"><Goal aria-hidden="true" strokeWidth={1.3} /></div>
            <div><h2>FutBR</h2><p>Verde e amarelo: drible, chute carregado e equipes de até cinco jogadores com IA tática.</p></div>
            <div className="game-card-bottom"><span>Bots e online</span><span>Explorar <ArrowUpRight aria-hidden="true" /></span></div>
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
