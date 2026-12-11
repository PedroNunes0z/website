import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/game-engine.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const engine = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const state = engine.createBotGame({ blue: 0, orange: 1 });
const bot = state.players.find((player) => player.bot);
state.ball.x = -60;
state.ball.y = 125;
state.ball.vx = 500;
state.ball.vy = 0;
console.log("before", { x: bot.x, y: bot.y, think: bot.think, skill: bot.skill });
engine.stepGame(state, {}, {}, 1 / 60);
console.log("after", { x: bot.x, y: bot.y, vx: bot.vx, vy: bot.vy, think: bot.think, intentX: bot.intentX, intentY: bot.intentY, role: bot.role, strike: bot.strikeIntent });
console.log("ball", state.ball);
