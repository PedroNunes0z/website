import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../lib/game-engine.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { createOnlineGame, createBotGame, botShotPower, resolveKickDirection, stepGame, applyGoal, reconcileAuthoritativeState, resetPositions, FULL_FIELD } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const roster = [
  { id: "white", name: "Branco", team: "blue", joinedAt: 0, lastSeen: 0 },
  { id: "orange", name: "Laranja", team: "orange", joinedAt: 0, lastSeen: 0 },
];

const input = (extra = {}) => ({
  x: 0, y: 0, kickSeq: 0, dashSeq: 0, aimX: 0, aimY: 0,
  power: 0, spin: false, charging: false, ...extra,
});

test("jogadores saem um pouco do campo, mas colidem entre si", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 300;
  state.ball.y = 180;
  state.players[0].x = -530;
  stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.players[0].x, -530);
  state.players[0].x = 0;
  state.players[0].y = 0;
  state.players[1].x = 12;
  state.players[1].y = 0;
  stepGame(state, {}, {}, 1 / 60);
  assert.ok(Math.hypot(state.players[1].x - state.players[0].x, state.players[1].y - state.players[0].y) >= 31.9);
});

test("a bola rebate na parede e não deixa o campo pela lateral", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 0;
  state.ball.y = -267;
  state.ball.vy = -400;
  stepGame(state, {}, {}, 1 / 60);
  assert.ok(state.ball.y >= -272);
  assert.ok(state.ball.vy > 0);
  state.ball.x = 586;
  state.ball.y = 180;
  state.ball.vx = 500;
  stepGame(state, {}, {}, 1 / 60);
  assert.ok(state.ball.x <= 592.001);
  state.ball.x = 596;
  state.ball.y = 180;
  state.ball.vx = 1000;
  stepGame(state, {}, {}, 1 / 60);
  assert.ok(state.ball.x <= 592.001);
});

test("não chuta de costas; chute em frente sai reto, sem curva", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  state.ball.x = player.x - 24;
  state.ball.y = player.y;
  const kicks = {};
  stepGame(state, { white: input({ kickSeq: 1, aimX: player.x + 200, aimY: player.y, power: 1 }) }, kicks, 1 / 60);
  assert.equal(state.ball.spin ?? 0, 0);
  assert.ok(Math.abs(state.ball.vx) < 1);

  state.ball.x = player.x + 24;
  state.ball.y = player.y;
  state.ball.vx = 0;
  state.ball.vy = 0;
  stepGame(state, { white: input({ kickSeq: 2, aimX: player.x + 200, aimY: player.y, power: 1 }) }, kicks, 1 / 60);
  assert.equal(state.ball.spin ?? 0, 0);
  assert.ok(state.ball.vx > 0);
  assert.ok(Math.abs(state.ball.vy) < 1);
});

test("o chute respeita o cone de 45 graus em todas as orientações", () => {
  const player = { x: 0, y: 0 };
  for (const angle of [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI]) {
    const ball = { x: Math.cos(angle) * 35, y: Math.sin(angle) * 35 };
    const aim = angle + Math.PI * 0.4;
    const direction = resolveKickDirection(player, ball, Math.cos(aim) * 200, Math.sin(aim) * 200);
    assert.ok(direction);
    const dot = (direction.x * ball.x + direction.y * ball.y) / 35;
    assert.ok(dot >= Math.cos(Math.PI / 4) - 0.0001);
    assert.equal(resolveKickDirection(player, ball, -ball.x, -ball.y), null);
  }
});

test("chute só acontece encostado na bola", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  state.ball.x = player.x + 45; // fora do contato (16 + 8)
  state.ball.y = player.y;
  stepGame(state, { white: input({ kickSeq: 1, aimX: player.x + 200, aimY: player.y, power: 1 }) }, {}, 1 / 60);
  assert.ok(Math.abs(state.ball.vx) < 1);
  state.ball.x = player.x + 24; // encostado
  stepGame(state, { white: input({ kickSeq: 2, aimX: player.x + 200, aimY: player.y, power: 1 }) }, {}, 1 / 60);
  assert.ok(state.ball.vx > 100);
});

test("treino sem bots: só o jogador local", () => {
  const state = createBotGame({ blue: 0, orange: 0 }, FULL_FIELD);
  assert.equal(state.players.length, 1);
  const player = state.players[0];
  const before = player.x;
  for (let frame = 0; frame < 30; frame++) stepGame(state, { local: input({ x: 1 }) }, {}, 1 / 60);
  assert.ok(player.x > before);
});

test("fricção tangencial: bola escorregando pelo jogador perde velocidade lateral", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  player.x = 0; player.y = 0; player.vx = 0; player.vy = 0;
  state.ball.x = 0; state.ball.y = -23; // encostada no topo do jogador
  state.ball.vx = 150; state.ball.vy = 0;
  for (let frame = 0; frame < 3; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(Math.abs(state.ball.vx) < 120, `vx=${state.ball.vx}`);
});

test("conduzir a bola reduz a velocidade do jogador", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  for (let frame = 0; frame < 90; frame++) {
    state.ball.x = player.x + 20;
    state.ball.y = player.y;
    state.ball.vx = 0; state.ball.vy = 0;
    stepGame(state, { white: input({ x: 1 }) }, {}, 1 / 60);
  }
  const speed = Math.hypot(player.vx, player.vy);
  assert.ok(speed > 40 && speed <= 82, `velocidade conduzindo=${speed}`);
});

test("o dash segue o cursor e respeita o intervalo", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  state.ball.x = 300; state.ball.y = 180;
  const before = player.x;
  stepGame(state, { white: input({ dashSeq: 1, aimX: 300, aimY: player.y }) }, {}, 1 / 60);
  assert.ok(player.x > before + 4);
  assert.ok(player.dashCooldown > 0);
  stepGame(state, { white: input({ dashSeq: 2, aimX: 300, aimY: player.y }) }, {}, 1 / 60);
  assert.ok(player.dashRemaining < 0.11);
});

test("bola rápida empurra o jogador (knockback)", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  player.x = 0; player.y = 0;
  state.ball.x = -40; state.ball.y = 0;
  state.ball.vx = 600; state.ball.vy = 0;
  for (let frame = 0; frame < 30 && player.knockX <= 10; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(player.knockX > 10, `knockX=${player.knockX}`);
  assert.ok(player.x > 0);
});

test("a força dos bots varia e não usa potência máxima", () => {
  const state = createBotGame({ blue: 0, orange: 1 }, FULL_FIELD);
  const bot = state.players[1];
  const first = botShotPower(bot, state);
  state.elapsed = 1.4;
  const second = botShotPower(bot, state);
  assert.ok(first >= 0.3 && first <= 0.74);
  assert.ok(second >= 0.3 && second <= 0.74);
  assert.notEqual(first, second);
});

test("haxball só conta gol quando a bola ultrapassa a linha inteira", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 606;
  state.ball.y = 0;
  stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.score.blue, 0);
  state.ball.x = 613;
  stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.score.blue, 0); // espera: na rede, sem placar ainda
  for (let frame = 0; frame < 60; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.score.blue, 1);
});

test("a bola de futebol gira enquanto se move", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.vx = 200;
  stepGame(state, {}, {}, 1 / 60);
  assert.notEqual(state.ball.rotation, 0);
});

test("jogadores param rapidamente ao soltar o movimento", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  state.ball.y = 180;
  for (let frame = 0; frame < 60; frame++) stepGame(state, { white: input({ x: 1 }) }, {}, 1 / 60);
  assert.ok(Math.hypot(player.vx, player.vy) <= 95.01);
  for (let frame = 0; frame < 12; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(Math.hypot(player.vx, player.vy) < 10);
});

test("a bola tem limite de velocidade", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 0;
  state.ball.y = 120;
  state.ball.vx = 2000;
  stepGame(state, {}, {}, 1 / 60);
  assert.ok(Math.hypot(state.ball.vx, state.ball.vy) <= 700.01);
});

test("um gol atualiza o placar e pausa a partida", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 500;
  state.ball.y = 0;
  state.ball.vx = 700;
  stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.score.blue, 0); // espera: bola na rede, sem placar ainda
  for (let frame = 0; frame < 60; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.score.blue, 1);
  assert.ok(state.freeze > 0);
});

test("sem autoridade o convidado não marca gol nem pausa, e a bola não escapa da rede", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 612;
  state.ball.y = 0;
  state.ball.vx = 700;
  for (let frame = 0; frame < 60; frame++) stepGame(state, {}, {}, 1 / 60, { authoritative: false });
  assert.equal(state.score.blue, 0);
  assert.equal(state.freeze, 0);
  assert.equal(state.winner, null);
  // Esperando o gelo do snapshot do host, a bola pode ir até o fundo da rede
  // (500 + 70 - 8), mas nunca atravessá-la.
  assert.ok(state.ball.x <= 662.001, `bola em ${state.ball.x}`);
  assert.ok(state.ball.x >= -662.001, `bola em ${state.ball.x}`);
});

test("a rede amortece a bola em vez de devolvê-la ao campo", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 640;
  state.ball.y = 0;
  state.ball.vx = 600;
  state.ball.vy = 120;
  const speedBefore = Math.hypot(state.ball.vx, state.ball.vy);
  for (let frame = 0; frame < 30; frame++) stepGame(state, {}, {}, 1 / 60, { authoritative: false });
  const speedAfter = Math.hypot(state.ball.vx, state.ball.vy);
  assert.ok(speedAfter < speedBefore * 0.5, `rede não amortecedu: ${speedBefore} -> ${speedAfter}`);
  assert.ok(state.ball.x <= 662.001, `bola em ${state.ball.x}`);
});

test("gol adiado: onGoal avisa sem marcar nem gelar (replay decide o placar)", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  state.ball.x = 612;
  state.ball.y = 0;
  let reported = null;
  let crossed = null;
  const opts = { deferGoal: true, onGoal: (team) => { reported = team; }, onCross: (team) => { crossed = team; } };
  stepGame(state, {}, {}, 1 / 60, opts);
  assert.equal(crossed, "blue");
  assert.equal(reported, null);
  assert.equal(state.score.blue, 0);
  for (let frame = 0; frame < 60; frame++) stepGame(state, {}, {}, 1 / 60, opts);
  assert.equal(reported, "blue");
  assert.equal(state.score.blue, 0);
  assert.equal(state.freeze, 0);
  applyGoal(state, reported);
  assert.equal(state.score.blue, 1);
  assert.ok(state.freeze > 0);
});

test("haxball anda com teto de 95", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  state.ball.x = 300;
  state.ball.y = 180;
  for (let frame = 0; frame < 180; frame++) stepGame(state, { white: input({ x: 1 }) }, {}, 1 / 60);
  assert.ok(Math.hypot(player.vx, player.vy) <= 95.01);
});

test("campo 2x2 é menor e o gol acompanha a boca da rede", () => {
  const small = createOnlineGame(roster);
  assert.equal(small.field.w, 560);
  assert.ok(small.field.w < 1000, `campo com ${small.field.w}`);
  const hw = small.field.w / 2;
  small.ball.x = hw + 8;
  small.ball.y = 0;
  stepGame(small, {}, {}, 1 / 60);
  assert.equal(small.score.blue, 0);
  small.ball.x = hw + 13;
  stepGame(small, {}, {}, 1 / 60);
  assert.equal(small.score.blue, 0); // espera antes do placar
  for (let frame = 0; frame < 60; frame++) stepGame(small, {}, {}, 1 / 60);
  assert.equal(small.score.blue, 1);
});

test("bot perseguidor ataca o gol adversário sem fazer gol contra", () => {
  const state = createBotGame({ blue: 0, orange: 1 }, FULL_FIELD);
  state.ball.x = 100;
  state.ball.y = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  for (let frame = 0; frame < 180; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(state.ball.x < 100 || state.score.orange === 1, `bola em ${state.ball.x}`);
  assert.equal(state.score.blue, 0);
});

test("goleiro bot segura a linha do gol em vez de passear", () => {
  const state = createBotGame({ blue: 0, orange: 3 }, FULL_FIELD);
  state.ball.x = 0;
  state.ball.y = 200;
  state.ball.vx = 0;
  state.ball.vy = 0;
  const goalie = state.players[3];
  assert.ok(goalie.x < 400, `goleiro saiu em ${goalie.x}`);
  for (let frame = 0; frame < 180; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(goalie.x > 400, `goleiro em ${goalie.x}`);
  assert.ok(Math.abs(goalie.x - 466) < 120, `goleiro longe da linha: ${goalie.x}`);
});

test("reset volta todo mundo à formação antes da contagem", () => {
  const state = createBotGame({ blue: 1, orange: 1 });
  const kicks = {};
  for (let frame = 0; frame < 120; frame++) stepGame(state, {}, kicks, 1 / 60);
  for (const player of state.players) {
    player.x += 123;
    player.y -= 77;
    player.vx = 200;
    player.knockX = 50;
  }
  state.ball.x = 300;
  state.ball.vx = 400;
  resetPositions(state);
  assert.equal(state.ball.x, 0);
  assert.equal(state.ball.vx, 0);
  for (const player of state.players) {
    assert.equal(player.vx, 0);
    assert.equal(player.vy, 0);
    assert.equal(player.knockX, 0);
    assert.ok(Math.abs(player.x) > 50, `jogador fora da formação em x=${player.x}`);
  }
});

test("bola que sai de volta antes da espera não vale gol", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  let crossed = 0;
  const opts = { onCross: () => { crossed += 1; } };
  state.ball.x = 609.5;
  state.ball.y = 0;
  state.ball.vx = -100;
  state.ball.vy = 0;
  stepGame(state, {}, {}, 1 / 60, opts);
  assert.equal(crossed, 1);
  for (let frame = 0; frame < 5; frame++) stepGame(state, {}, {}, 1 / 60, opts);
  assert.equal(state.score.blue, 0);
  assert.equal(state.score.orange, 0);
  assert.equal(state.goalPending, null);
});

test("encostar devagar quase não desloca a bola", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  player.x = 0;
  player.y = 0;
  player.vx = 0;
  player.vy = 0;
  state.ball.x = -40;
  state.ball.y = 0;
  state.ball.vx = 50;
  state.ball.vy = 0;
  for (let frame = 0; frame < 60; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(Math.hypot(state.ball.vx, state.ball.vy) < 45, `bola a ${Math.hypot(state.ball.vx, state.ball.vy)}`);
  assert.ok(state.ball.x < 20, `bola em ${state.ball.x}`);
});

test("bola rápida empurra o jogador para trás", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  player.x = 0;
  player.y = 0;
  player.vx = 0;
  player.vy = 0;
  state.ball.x = -60;
  state.ball.y = 0;
  state.ball.vx = 700;
  state.ball.vy = 0;
  for (let frame = 0; frame < 8; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.ok(player.x > 0.5, `jogador em ${player.x}`);
  assert.ok(player.vx > 20, `vx em ${player.vx}`);
});

test("cada time ganha uma bandeira distinta na partida", () => {
  for (let i = 0; i < 5; i++) {
    const state = createBotGame({ blue: 1, orange: 1 }, FULL_FIELD);
    assert.ok(/^[a-z-]+$/.test(state.flags.blue));
    assert.ok(/^[a-z-]+$/.test(state.flags.orange));
    assert.notEqual(state.flags.blue, state.flags.orange);
  }
});

test("chute acende o clarão no jogador e na bola, que apaga sozinho", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const player = state.players[0];
  state.ball.x = player.x + 24;
  state.ball.y = player.y;
  state.ball.vx = 0;
  state.ball.vy = 0;
  stepGame(state, { white: input({ kickSeq: 1, aimX: player.x + 200, aimY: player.y, power: 1 }) }, {}, 1 / 60);
  assert.ok(player.flash > 0);
  assert.ok((state.ball.flash ?? 0) > 0);
  for (let frame = 0; frame < 36; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.equal(player.flash, 0);
  assert.equal(state.ball.flash, 0);
});

test("a reconciliação aproxima o estado do host sem trocá-lo de uma vez", () => {
  const local = createOnlineGame(roster, FULL_FIELD);
  const target = createOnlineGame(roster, FULL_FIELD);
  local.ball.x = 10;
  target.ball.x = 30;
  local.players[1].x = 120;
  target.players[1].x = 160;
  local.players[0].x = -210;
  target.players[0].x = -200;
  reconcileAuthoritativeState(local, target, "white", 1 / 60);
  assert.ok(local.ball.x > 10 && local.ball.x < 30);
  assert.ok(local.players[1].x > 120 && local.players[1].x < 160);
  assert.equal(local.players[0].x, -210);
});

test("a reconciliação faz snap em divergência grande e copia o estado do host", () => {
  const local = createOnlineGame(roster, FULL_FIELD);
  const target = createOnlineGame(roster, FULL_FIELD);
  target.ball.x = 300;
  target.score.blue = 3;
  target.freeze = 1.2;
  target.elapsed = 42;
  target.winner = "orange";
  target.players[0].x = 0;
  target.players[0].lastDashSeq = 2;
  target.players.push({ ...target.players[0], id: "extra", name: "Extra", team: "orange", lastDashSeq: 0 });
  local.players[0].lastDashSeq = 5;
  local.players.pop();
  reconcileAuthoritativeState(local, target, "white", 1 / 60);
  assert.equal(local.ball.x, 300);
  assert.equal(local.score.blue, 3);
  assert.equal(local.freeze, 1.2);
  assert.equal(local.elapsed, 42);
  assert.equal(local.winner, "orange");
  assert.equal(local.players.length, 3);
  assert.equal(local.players[0].lastDashSeq, 5);
});

test("a reconciliação é inofensiva sem alvo ou quando local e alvo são o mesmo objeto", () => {
  const state = createOnlineGame(roster, FULL_FIELD);
  const before = state.ball.x;
  reconcileAuthoritativeState(state, null, "white", 1 / 60);
  reconcileAuthoritativeState(state, state, "white", 1 / 60);
  assert.equal(state.ball.x, before);
});

test("reiniciar a partida zera relógio, placar e gelo na reconciliação", () => {
  const local = createOnlineGame(roster, FULL_FIELD);
  const target = createOnlineGame(roster, FULL_FIELD);
  local.elapsed = 120;
  local.freeze = 0.8;
  local.score.blue = 4;
  reconcileAuthoritativeState(local, target, "white", 1 / 60);
  assert.equal(local.elapsed, 0);
  assert.equal(local.freeze, 0);
  assert.equal(local.score.blue, 0);
});


test("a dificuldade muda a reação e a precisão dos bots", () => {
  const easy = createBotGame({ blue: 0, orange: 1, difficulty: "easy" }, FULL_FIELD);
  const hard = createBotGame({ blue: 0, orange: 1, difficulty: "hard" }, FULL_FIELD);
  stepGame(easy, {}, {}, 1 / 60);
  stepGame(hard, {}, {}, 1 / 60);
  assert.ok(easy.players[1].skill < hard.players[1].skill);
  assert.ok(easy.players[1].think > hard.players[1].think);
});

test("os bots do FutBR jogam para o gol adversário e não marcam contra", () => {
  const state = createBotGame({ blue: 0, orange: 3, difficulty: "hard" }, FULL_FIELD);
  for (let frame = 0; frame < 60 * 25; frame++) stepGame(state, {}, {}, 1 / 60);
  assert.equal(state.score.blue, 0);
  assert.ok(state.score.orange >= 1, `placar ${state.score.blue} x ${state.score.orange}`);
});
