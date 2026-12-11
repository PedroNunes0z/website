import type { Metadata } from "next";
import { ArrowUpRight, Goal } from "lucide-react";
import Link from "next/link";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";

export const metadata: Metadata = {
  title: "Games | Pedro Nunes",
  description: "FutBR em partidas contra bots com IA tática ou salas públicas online.",
};

export default function GamesPage() {
  return (
    <>
      <Header />
      <main className="games-page shell">
        <div className="games-intro">
          <h1>Jogos com código e competição</h1>
          <p>Um jogo de arena para enfrentar bots ou entrar em salas públicas. Escolha o campo e comece a partida.</p>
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
