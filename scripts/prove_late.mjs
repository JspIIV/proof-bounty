// The steward's exact case: a claim the CLI sent while the bounty still read OPEN lands after another claim paid it.
// The contract refuses it before any round; its own result must be NONE_STORED, not the earlier PAID.
//   PCHG=... node scripts/prove_late.mjs <bountyId>
import fs from 'fs'; import path from 'path'; import url from 'url';
import { client, reader as mk, fees } from './net.mjs';
import { signer } from './keys.mjs';
const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const AT = JSON.parse(fs.readFileSync(path.join(ROOT, 'deployment.json'), 'utf8')).address;
const { claimResult } = await import('../cli/lib/bounties.mjs');
const reader = mk(), id = process.argv[2] || '1';
const read = async (fn, args) => JSON.parse(await reader.readContract({ address: AT, functionName: fn, args }));
const agent = await signer('portal_agent'); const c = client(agent.privateKey);
const b = await read('bounty', [id]);
const hash = await c.writeContract({ address: AT, functionName: 'claim', args: [id, '1125'], value: 0n, fees: await fees(c) });
let t; for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 8000)); t = await reader.getTransaction({ hash }); if (['ACCEPTED', 'FINALIZED', 'UNDETERMINED', 'CANCELED', 'LEADER_TIMEOUT', 'VALIDATORS_TIMEOUT'].includes(t.statusName)) break; }
const own = await claimResult(hash, t.statusName);
const stored = await read('claims_of', [id]);
const checks = [
  { label: `bounty ${id} was already ${b.status} when this claim landed`, ok: b.status === 'PAID' },
  { label: 'this transaction reports NONE_STORED: refused before any round, no ruling, no reward', ok: own.verdict === 'NONE_STORED', detail: own.why },
  { label: 'the bounty still holds exactly one ruling, the earlier PAID one, which the old read would have shown', ok: stored.length === 1 && stored[0].verdict === 'PAID' },
];
for (const k of checks) console.log(`  ${k.ok ? 'PASS' : 'FAIL'}  ${k.label}${k.detail ? ' | ' + k.detail : ''}`);
const race = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'race.json'), 'utf8'));
race.late = { tx: hash, status: t.statusName, result: own, checks };
fs.writeFileSync(path.join(ROOT, 'results', 'race.json'), JSON.stringify(race, null, 2));
process.exit(0);
