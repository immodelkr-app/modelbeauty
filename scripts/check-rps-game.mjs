// 가위바위보 DB 함수 자체 점검 (운영 DB가 아닌 메모리 Postgres에서 마이그레이션을 그대로 실행)
// 실행: npm i --no-save @electric-sql/pglite && node scripts/check-rps-game.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA model_beauty; CREATE TABLE model_beauty.live_streams (id UUID PRIMARY KEY);`);
await db.exec(readFileSync(new URL("../supabase/migrations/00061_live_rps_game.sql", import.meta.url), "utf8"));
await db.exec("SET search_path = model_beauty, public");

const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const stream = await one("INSERT INTO live_streams VALUES (gen_random_uuid()) RETURNING id");
const create = () => one("INSERT INTO live_rps_games (stream_id, prize_label, winner_target) VALUES ($1, '쿠폰', 1) RETURNING id", [stream]);
const game = await create();
await assert.rejects(create, /one_active/);

const row = async () => (await db.query("SELECT * FROM live_rps_games WHERE id = $1", [game])).rows[0];
const start = () => one("SELECT live_rps_start_round($1)", [game]);
const reveal = (pick) => one("SELECT live_rps_reveal($1, $2)", [game, pick]);
const [A, B, C] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-00000000000${n}`);
const pick = async (user, hand, round) => one("SELECT live_rps_pick($1, $2, $3, 'n', $4)", [game, round ?? (await row()).round, user, hand]);
// 라운드 시작 후 sec초가 지난 상태로 만든다
const elapse = (sec) => db.query("UPDATE live_rps_games SET pick_closes_at = now() + make_interval(secs => 10 - $2), host_closes_at = now() + make_interval(secs => 15 - $2) WHERE id = $1", [game, sec]);

// 1라운드: 바위=승, 보=패, 가위=무(탈락)
assert.equal(await pick(A, "rock"), "not_open");
assert.equal(await start(), true);
assert.equal(await start(), false);
assert.equal(await pick(A, "rock"), "ok");
assert.equal(await pick(A, "paper"), "already");
assert.equal(await pick(B, "paper"), "ok");
assert.equal(await pick(C, "scissors"), "ok");
assert.equal(await reveal("scissors"), "not_closed");
await elapse(12);
assert.equal(await pick("00000000-0000-0000-0000-000000000009", "rock"), "too_late");
assert.equal(await reveal(null), "waiting");
assert.equal(await reveal("scissors"), "ok");
assert.equal(await reveal("rock"), "not_open");
const results = (await db.query("SELECT result FROM live_rps_entries ORDER BY master_user_id")).rows.map((r) => r.result);
assert.deepEqual(results, ["win", "lose", "tie"]);
assert.equal((await row()).survivor_count, 1);

// 2라운드: 탈락자 차단, 전원 탈락이면 무효 → 생존자 유지
await start();
assert.equal(await pick(B, "rock"), "eliminated");
assert.equal(await pick(A, "rock", 1), "not_open");
assert.equal(await pick(A, "rock"), "ok");
await elapse(11);
await reveal("paper");
let g = await row();
assert.deepEqual([g.last_round_survivors, g.eligible_round, g.survivor_count], [0, 1, 1]);

// 3라운드: 5초 초과 → 자동 선택 (늦게 누른 손은 무시)
const autoPicks = new Set();
for (let i = 0; i < 60; i++) {
  await start();
  await elapse(17);
  assert.equal(await reveal(i % 2 ? "rock" : null), "auto");
  g = await row();
  assert.equal(g.host_auto, true);
  autoPicks.add(g.host_pick);
}
assert.deepEqual([...autoPicks].sort(), ["paper", "rock", "scissors"]);
console.log("ok");
