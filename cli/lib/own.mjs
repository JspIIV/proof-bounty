// Which ruling did THIS claim transaction store? Never "the newest claim on the bounty": two eligible claims can
// overlap, the other one can pay first, and its PAID ruling is then the newest even though this transaction stored
// nothing and sent nothing.
//
// The Bradbury node does not hand back a write's return value, but every transaction carries its own round output
// (eqBlocksOutputs), and the contract puts the claim id into it before the round. ownClaim reads that id from the
// watched transaction alone, reads get_claim(id), and accepts the record only if it is the same ruling (claim id,
// claimant, PR, verdict, evidence digest). A transaction refused before any round (the bounty already closed, say)
// has no round output, so it is reported as storing no ruling.
import { abi } from 'genlayer-js';

const hexBytes = (h) => {
  const s = String(h || '').replace(/^0x/, '');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
};
const plain = (v) => v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, plain(x)]))
  : Array.isArray(v) ? v.map(plain) : typeof v === 'bigint' ? Number(v)
  : (v && typeof v === 'object' && !(v instanceof Uint8Array)) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;

/** The ruling the transaction's own round agreed on, or {none: reason}. Pure: takes a gen_getTransactionReceipt result. */
export function roundOutput(receipt) {
  if (!receipt) return { none: 'the transaction was not found' };
  // A round that timed out or found no majority keeps its leader's output in the receipt, and may later read as
  // FINALIZED, but the contract stored nothing. Only result 1 (the majority agreed) is a ruling.
  if (Number(receipt.result) !== 1) return { none: `the validators did not agree in this transaction (${{ 2: 'they disagreed', 3: 'they ran out of time', 5: 'no majority' }[receipt.result] || 'no completed vote'})` };
  const result = String(receipt.txExecutionResultName || '');
  if (result && result !== 'FinishedWithReturn') return { none: `the transaction ended ${result}` };
  if (!receipt.eqBlocksOutputs || /^(0x)?$/.test(receipt.eqBlocksOutputs)) return { none: 'the contract refused the claim before any round (for example, the bounty was already closed)' };
  let outs;
  try { outs = plain(abi.calldata.decode(hexBytes(receipt.eqBlocksOutputs))).nd_outs; } catch { return { none: 'the round output could not be read' }; }
  const first = Array.isArray(outs) ? outs[0] : null;
  if (!first) return { none: 'the contract refused the claim before any round (for example, the bounty was already closed)' };
  if (!(first instanceof Uint8Array) || first.length < 2 || first[0] !== 0) return { none: 'the round returned no ruling' };
  let rec;
  try { rec = plain(abi.calldata.decode(first.subarray(1))); } catch { return { none: 'the round output could not be read' }; }
  if (!rec || typeof rec !== 'object') return { none: 'the round output could not be read' };
  if (!rec.claim) return { none: `the round ruled nothing (${rec.verdict || 'no verdict'})` };
  return { record: rec };
}

const SAME = ['claim', 'claimant', 'pr', 'verdict', 'evidence'];

/** The stored ruling this transaction created, or {none: reason}. getClaim(id) returns the parsed get_claim view. */
export async function ownClaim(receipt, getClaim) {
  const out = roundOutput(receipt);
  if (out.none) return out;
  const r = out.record;
  if (receipt.sender && String(r.claimant).toLowerCase() !== String(receipt.sender).toLowerCase()) return { none: 'the round output names another claimant' };
  const stored = await getClaim(String(r.claim));
  if (!stored || stored.exists === false) return { none: 'the contract stored no ruling for this transaction', claim: String(r.claim) };
  for (const k of SAME) if (String(stored[k]).toLowerCase() !== String(r[k]).toLowerCase()) return { none: `claim ${r.claim} is another transaction's ruling`, claim: String(r.claim) };
  return { ruling: stored };
}
