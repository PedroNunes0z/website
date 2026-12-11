import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/game-engine.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const engine = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

for (const difficulty of ["hard", "normal"]) {
  const state = engine.createBotGame({ blue: 0, orange: 3, difficulty });
  const kicks = {};
  let maxSpeed = 0;
  let strikes = 0;
  for (let frame = 0; frame < 60 * 45; frame++) {
    engine.stepGame(state, {}, kicks, 1 / 60);
    maxSpeed = Math.max(maxSpeed, Math.hypot(state.ball.vx, state.ball.vy));
    if (state.players.some((player) => player.flash > 0.17)) strikes += 1;
  }
  console.log(difficulty, {
    score: state.score,
    winner: state.winner,
    ball: { x: Math.round(state.ball.x), y: Math.round(state.ball.y) },
    maxSpeed: Math.round(maxSpeed),
    strikes,
    players: state.players.map((p) => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y), role: p.role })),
  });
}
