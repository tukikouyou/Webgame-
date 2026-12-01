/* 可选的冒烟测试:核对本分支(claude-review-20261201)几处修复的行为。
   ⚠ 写这个文件时的环境不允许执行 node 脚本,所以它【从未被运行过】,也因权限限制没能删掉。
   想用就在项目根目录运行:  node _smoke_run.mjs   (只依赖已有的 vite,不需要新装东西)
   不想要就直接删除 _smoke.ts 和 _smoke_run.mjs,没有任何代码引用它们,也不参与构建和类型检查。
   如果有断言失败,先怀疑测试本身写错,再怀疑被测代码。 */
import { createState, resetState } from './src/core/state';
import { step } from './src/core/step';
import { waveChoices, fireEvent, ARENA_EVENTS } from './src/core/events';
import { respawnEnemies } from './src/core/wave';
import { emptyMeta } from './src/core/meta';
import { applyDamage } from './src/core/damage';
import { createState as idleCreate } from './src/idle/core/state';
import { step as idleStep } from './src/idle/core/step';
import { T } from './src/idle/config/tuning';
import { colsPerDim } from './src/idle/core/grid';
import { updateBoss } from './src/idle/core/field';

let fail = 0;
const ok = (cond: boolean, msg: string, extra: unknown = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + msg, extra); if (!cond) fail++; };
const H = 1 / 60;

// ---------- 原版 ----------
{
  const s = createState(12345);
  const m = emptyMeta();
  resetState(s, m, 12345);
  const cfg0 = JSON.stringify(s.cfg);
  const p = s.cannons[s.playerIdx];

  // F2: 三选一写 runMod,不改 cfg
  s.wave = 5;
  const want = new Set(['fire', 'speed', 'dmg']);
  for (let i = 0; i < 500 && want.size; i++) {
    for (const ch of waveChoices(s, p, s.rng.next)) if (want.has(ch.id)) { ch.apply(s, p); want.delete(ch.id); }
  }
  ok(want.size === 0, '三个数值强化都被抽到并应用');
  ok(JSON.stringify(s.cfg) === cfg0, 'F2 应用强化后 cfg 不变');
  ok(s.runMod.fireRateAdd[p.idx] === 15 && s.runMod.speedAdd[p.idx] === 20 && s.runMod.dmgAdd[p.idx] === 1, 'F2 runMod 记录强化', JSON.stringify(s.runMod));

  // F2/F4: 复活写 runMod.aiFireRate,不改 cfg
  s.wave = 2;
  respawnEnemies(s, m);
  ok(s.runMod.aiFireRate === 432 && JSON.stringify(s.cfg) === cfg0, 'F2 第2波 aiFireRate=432 且 cfg 不变', s.runMod.aiFireRate);

  // 弹雨计数 + 跑 90 秒不抛错,counts 与实际一致
  for (let i = 0; i < 5; i++) fireEvent(s, ARENA_EVENTS[0]);
  for (let i = 0; i < 90 * 60; i++) { step(s, H); if (i % 600 === 0) fireEvent(s, ARENA_EVENTS[0]); }
  const real = [0, 0, 0, 0];
  for (const mb of s.marbles) real[mb.c]++;
  // 只比存活的队伍:被淘汰的队伍 counts 直接清零,残留弹珠下一步才丢弃
  ok(s.cannons.every(c => !c.alive || real[c.idx] === s.counts[c.idx]), 'counts 与场上弹珠数一致(含弹雨)', JSON.stringify([real, s.counts]));
  ok(s.cannons.every(c => Number.isFinite(c.hp) && Number.isFinite(c.ammo)), '90 秒模拟后数值有限');

  // F3: 小数残血保留
  s.cellHp[0] = 1; s.cellHp[0] -= 0.3;
  ok(Math.abs(s.cellHp[0] - 0.7) < 1e-6, 'F3 cellHp 保留小数', s.cellHp[0]);

  // 淘汰队列:同一帧玩家双杀 → 两个 kill 都在
  s.elimQueue = [];
  const ais = s.cannons.filter(c => c.idx !== s.playerIdx);
  for (const c of ais) { c.alive = true; c.lives = 0; c.shield = 0; c.shieldHp = 0; c.hp = 1; }
  applyDamage(s, ais[0], 999, s.playerIdx);
  applyDamage(s, ais[1], 999, s.playerIdx);
  applyDamage(s, ais[2], 999, ais[0].idx);
  ok(JSON.stringify(s.elimQueue) === '["kill","kill","aiKill"]', '淘汰队列按顺序保留', JSON.stringify(s.elimQueue));

  // F1/F2: 新开一局全部复位
  s.gameOver = true;
  resetState(s, m, 777);
  ok(!s.gameOver && s.elimQueue.length === 0 && s.runMod.aiFireRate === null
    && s.runMod.fireRateAdd.every(v => v === 0) && s.runMod.dmgAdd.every(v => v === 0) && s.runMod.speedAdd.every(v => v === 0)
    && JSON.stringify(s.cfg) === cfg0, 'F1/F2 resetState 后 gameOver/队列/runMod 复位、cfg 仍是初始值');
}

// ---------- idle ----------
{
  const s = idleCreate(42);
  for (let i = 0; i < 300 * 60; i++) idleStep(s, H);
  ok(Number.isFinite(s.run.coins) && Number.isFinite(s.run.front) && s.run.front >= 0, 'idle 300 秒模拟数值有限', JSON.stringify({ front: s.run.front, coins: Math.round(s.run.coins) }));

  // F8: 把 boss 换成 2 维的,前线留在 1 维(模拟刚升维被推回) → 火力应为 1 区档(bossFireBase)
  const b = s.run.boss!;
  b.dim = 2; b.col = 2 * colsPerDim() - 1; b.alive = true; b.board = false; b.fireAcc = 0;
  s.run.fieldEnd = 2 * colsPerDim();
  s.run.front = colsPerDim() - 1;
  // 直接调用 updateBoss 1 秒,数 spawn 次数
  let n = 0;
  for (let i = 0; i < 60; i++) updateBoss(s, H, () => { n++; });
  const expect = b.dim >= T.bossFullFireDim ? T.bossFire : T.bossFireBase;
  ok(Math.abs(n - expect) <= 1, 'F8 前线退回上一维时用本维 1 区火力', JSON.stringify({ spawned: n, expect, oldWouldBe: T.bossFireBase + T.bossFireStep * T.regionsPerDim }));
}

console.log(fail ? 'SMOKE FAILED: ' + fail : 'SMOKE OK');
process.exit(fail ? 1 : 0);
