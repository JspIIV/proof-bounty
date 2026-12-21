// Overlapping claims: two eligible claims on the same bounty, sent while the first is still in its round.
// Whichever pays first becomes the newest claim on the bounty, so "show the newest claim" would report the other
// transaction as PAID too. These tests hold every client (CLI, MCP, page) to the rule that a transaction is shown only
// the ruling it stored itself.
//
// The receipts in fixtures/race_receipts.json are the real Bradbury receipts of the race in results/race.json
// (bounty 8 on 0xB19CE4D6...): "first" ruled UNREADABLE and stored nothing, "second" stored claim 8/7 PAID, and
// "late" was sent after the bounty had closed. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { ownClaim, roundOutput } from '../cli/lib/own.mjs';

const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/race_receipts.json', import.meta.url), 'utf8'));
const PAID = fx.get_claim['8/7'];
// The contract as it stood after the race: one stored claim, 8/7, which is also the newest one on bounty 8.
const contract = async (id) => (id === '8/7' ? PAID : { exists: false });
const newestClaimOnBounty = () => PAID; // what the old clients showed for any claim transaction

test('the paying transaction is shown its own PAID ruling', async () => {
  const out = await ownClaim(fx.second, contract);
  assert.equal(out.ruling?.verdict, 'PAID');
  assert.equal(out.ruling?.claim, '8/7');
});

test('the overlapping transaction that stored nothing is never shown the other PAID', async () => {
  assert.equal(newestClaimOnBounty().verdict, 'PAID'); // the old lookup's answer, which was wrong
  const out = await ownClaim(fx.first, contract);
  assert.equal(out.ruling, undefined);
  assert.match(out.none, /UNREADABLE/);
});

test('the answer does not depend on which transaction is read first or on reading them at once', async () => {
  const [a1, b1] = await Promise.all([ownClaim(fx.first, contract), ownClaim(fx.second, contract)]);
  const [b2, a2] = await Promise.all([ownClaim(fx.second, contract), ownClaim(fx.first, contract)]);
  assert.deepEqual(a1, a2);
  assert.deepEqual(b1, b2);
  assert.equal(a1.ruling, undefined);
  assert.equal(b1.ruling.verdict, 'PAID');
});

test('a claim sent after the bounty closed stored nothing', async () => {
  const out = await ownClaim(fx.late, contract);
  assert.equal(out.ruling, undefined);
  assert.match(out.none, /before any round/);
});

test("a receipt from another sender cannot borrow the PAID ruling", async () => {
  const other = { ...fx.second, sender: '0x000000000000000000000000000000000000dEaD' };
  const out = await ownClaim(other, contract);
  assert.equal(out.ruling, undefined);
  assert.match(out.none, /another claimant/);
});

test('a stored claim that differs from the round output in any bound field is refused', async () => {
  for (const k of ['claimant', 'pr', 'verdict', 'evidence']) {
    const changed = { ...PAID, [k]: k === 'pr' ? 9999 : k === 'verdict' ? 'NOT_MERGED' : '0x' + '1'.repeat(40) };
    const out = await ownClaim(fx.second, async () => changed);
    assert.equal(out.ruling, undefined, `changed ${k} was accepted`);
    assert.match(out.none, /another transaction's ruling/);
  }
});

test('the round output id is the only id read', async () => {
  const asked = [];
  await ownClaim(fx.second, async (id) => { asked.push(id); return contract(id); });
  await ownClaim(fx.first, async (id) => { asked.push(id); return contract(id); });
  assert.deepEqual(asked, ['8/7']); // the empty transaction never asks for any claim
  assert.equal(roundOutput(fx.second).record.claim, '8/7');
});

test('a failed or missing transaction stores nothing', async () => {
  assert.match((await ownClaim(null, contract)).none, /not found/);
  assert.match((await ownClaim({ ...fx.second, txExecutionResultName: 'FinishedWithError' }, contract)).none, /ended FinishedWithError/);
});

test('the page uses the same own-transaction rule and no newest-claim lookup for results', () => {
  const page = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.match(page, /eqBlocksOutputs/);
  assert.match(page, /another transaction's ruling/);
  assert.match(page, /Number\(rc\.result\) !== 1/);
  assert.doesNotMatch(page, /latest_claim|newest_claim/);
});

// Real receipts from bounty 8 on 0x27b5415D...: "timed_out" was a claim whose validators ran out of time after its
// leader had already written 8/9 PAID into the receipt; the contract stored nothing. "paid_later" then paid as 8/9
// with the very same record. Matching the record alone would show the reward for both transactions.
test('a round that timed out is never shown the claim a later transaction stored under the same id', async () => {
  const now = async (id) => fx.get_claim[id] ?? { exists: false };
  assert.equal(fx.timed_out.eqBlocksOutputs !== '', true);
  const late = await ownClaim({ ...fx.timed_out, result: 1 }, now);
  assert.equal(late.ruling?.verdict, 'PAID'); // what the record alone would have said
  const out = await ownClaim(fx.timed_out, now);
  assert.equal(out.ruling, undefined);
  assert.match(out.none, /did not agree/);
  assert.equal((await ownClaim(fx.paid_later, now)).ruling?.claim, '8/9');
});

test('a timed out round that later reads as Finalized still stored nothing', async () => {
  assert.equal(fx.timed_out_then_finalized.statusName, 'Finalized');
  assert.match((await ownClaim(fx.timed_out_then_finalized, async (id) => fx.get_claim[id])).none, /did not agree/);
});

test('a receipt without a vote result is not taken as a ruling', async () => {
  const { result, ...bare } = fx.second;
  assert.equal((await ownClaim(bare, contract)).ruling, undefined);
});
