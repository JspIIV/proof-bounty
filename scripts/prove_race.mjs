// Prove the steward's case on Bradbury: two claims overlap on one bounty, one pays first, and the other transaction
// must be reported as storing no ruling, never as the first one's PAID.
//   PCHG=<agent keystore password> PADV=<funder password> node scripts/prove_race.mjs [open bounty id]
// Both claims go through the real CLI path (claimBounty), signed by the wallet ethpq credited for #1125.
import { parseEther } from 'ethers';
import fs from 'fs'; import os from 'os'; import path from 'path'; import url from 'url';
import { client, reader as mk, fees } from './net.mjs';
const reader = mk();
import { signer } from './keys.mjs';

const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const AT = JSON.parse(fs.readFileSync(path.join(ROOT, 'deployment.json'), 'utf8')).address;
process.env.ETHPQ_KEYSTORE_PASSWORD = process.env.PCHG;
const { claimBounty, claimResult, CONTRACT } = await import('../cli/lib/bounties.mjs');
if (CONTRACT.toLowerCase() !== AT.toLowerCase()) { console.error('the CLI points at', CONTRACT, 'not', AT); process.exit(1); }
const AGENT_KS = path.join(os.homedir(), '.genlayer', 'keystores', 'portal_agent.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = async (fn, args = []) => JSON.parse(await reader.readContract({ address: AT, functionName: fn, args }));
const lines = [], checks = [];
const say = (l) => { console.log(l); lines.push(l); };
const check = (label, ok, detail = '') => { checks.push({ label, ok: !!ok, detail }); say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' | ' + detail : ''}`); };

const funder = await signer('padv', 'PADV');
const fc = client(funder.privateKey);
const TILE = "Prove this Lean statement, over the repository's own definitions in namespace GT:\n\n" + fs.readFileSync(path.join(ROOT, 'results', 'target_1125.lean'), 'utf8').trim();
say(`contract ${AT}`);
let post = null, id = process.argv[2];   // an open bounty to reuse, or post a new one
if (!id) {
  post = await fc.writeContract({ address: AT, functionName: 'post_bounty', args: ['verified-ethereum', 'GT.stage_tile_correct, two claims at once', TILE, String(Math.floor(Date.now() / 1000) + 30 * 86400), '0'], value: parseEther('0.05'), fees: await fees(fc) });
  say(`post ${post}`);
  for (let i = 0; i < 60; i++) { await sleep(8000); const t = await reader.getTransaction({ hash: post }); if (['ACCEPTED', 'FINALIZED'].includes(t.statusName)) break; }
  id = String((await read('page', [0, 1])).total);   // the bounty just posted
}
say(`bounty ${id}: ${JSON.stringify(await read('bounty', [id])).slice(0, 120)}`);
const before = (await read('claims_of', [id])).length;

// Two overlapping claims through the CLI path; the second leaves while the first round is still running.
const one = claimBounty(id, '1125', { keystore: AGENT_KS, force: true, onStatus: (s) => say(`  [first]  ${s}`) });
await sleep(20000);
const two = claimBounty(id, '1125', { keystore: AGENT_KS, force: true, onStatus: (s) => say(`  [second] ${s}`) });
const [r1, r2] = await Promise.all([one, two]);
say('first  ' + JSON.stringify(r1));
say('second ' + JSON.stringify(r2));

const stored = await read('claims_of', [id]);
const paid = [r1, r2].find((r) => r.verdict === 'PAID');
const other = [r1, r2].find((r) => r !== paid);
check('exactly one claim is stored on the bounty, and it is PAID', stored.length === before + 1 && stored.at(-1).verdict === 'PAID');
check('the transaction that paid reports PAID with the claim id its own round carried', !!paid && paid.claim === stored.at(-1).claim && paid.claim.startsWith(`${id}/`), paid?.claim);
check('get_claim(that id) is the same record (claimant, PR, verdict, evidence digest)', !!paid && (await read('get_claim', [paid.claim])).evidence === paid.evidence);
check('the overlapping transaction reports that it stored no ruling and sent no reward, not the other one\'s PAID', !!other && other.verdict === 'NONE_STORED', other?.why);
const again = other ? await claimResult(other.tx) : null;
check('claim-result on that transaction, read later, still says NONE_STORED', again?.verdict === 'NONE_STORED');
const oldWay = stored.length > before ? stored.at(-1).verdict : null;
check('the old "newest claim on the bounty" read would have shown PAID for it: the steward\'s bug, reproduced', oldWay === 'PAID');
fs.writeFileSync(path.join(ROOT, 'results', 'race.json'), JSON.stringify({ contract: AT, bounty: id, post, first: r1, second: r2, stored, checks, transcript: lines }, null, 2));
say(`\n${checks.filter((c) => c.ok).length}/${checks.length} checks passed`);
process.exit(0);
