// Proof Bounty, as the CLI and the MCP server reach it. Reads are free view calls; a claim is one signed write.
// No key lives in this package: a claim signs with ETHPQ_PRIVATE_KEY, or with a keystore file whose password is
// in ETHPQ_KEYSTORE_PASSWORD.
import fs from 'fs';
import { createClient, createAccount } from 'genlayer-js';
import { testnetBradbury } from 'genlayer-js/chains';
import { ownClaim } from './own.mjs';

export const CONTRACT = process.env.PROOF_BOUNTY_ADDRESS || '0xB867355759801264E89D7a752Ed7C7B74662498c';
export const RPC = 'https://rpc.bradbury.genlayer.com';
export const CHAIN = 'https://rpc.testnet-chain.genlayer.com';
export const EXPLORER = 'https://scan.bradbury.genlayer.com';
export const OWNER = 'MuncleUscles';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let caller = null;
const realFetch = globalThis.fetch;
// The node answers reads only, so sends go to GenLayer Chain's own endpoint. The SDK quotes fees with an eth_call
// that has no sender, which the node refuses from the zero address. Reads the node refuses as over its limit are
// asked again; sends are never repeated.
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith(RPC) && init && typeof init.body === 'string') {
    if (/"eth_send/.test(init.body)) url = CHAIN;
    if (caller && init.body.includes('"eth_call"')) {
      const body = JSON.parse(init.body);
      for (const q of Array.isArray(body) ? body : [body]) if (q.method === 'eth_call' && q.params?.[0] && !q.params[0].from) q.params[0].from = caller;
      init = { ...init, body: JSON.stringify(body) };
    }
  }
  const sends = init && typeof init.body === 'string' && /"eth_send/.test(init.body);
  for (let i = 1; ; i++) {
    try {
      const res = await realFetch(url, init);
      const html = (res.headers.get('content-type') || '').includes('text/html');
      const refused = !sends && res.status < 500 && !html && /rate limit|exceeds defined limit|"code":-32603/i.test(await res.clone().text());
      if (sends || i >= 8 || (res.status < 500 && !html && !refused)) return res;
    } catch (e) { if (sends || i >= 8) throw e; }
    await sleep(Math.min(2000 * i, 15000));
  }
};

const reader = createClient({ chain: testnetBradbury, endpoint: RPC });
const view = async (fn, args = []) => JSON.parse(await reader.readContract({ address: CONTRACT, functionName: fn, args }));
const gen = (wei) => { const s = (BigInt(wei) * 10000n / 10n ** 18n).toString().padStart(5, '0'); return (s.slice(0, -4) + '.' + s.slice(-4)).replace(/\.?0+$/, '') || '0'; };

function shape(b) {
  return {
    id: b.id, repo: `${OWNER}/${b.track}`, title: b.title, target: b.target, reward_gen: gen(b.amount), reward_wei: b.amount,
    deadline: new Date(b.deadline * 1000).toISOString(), new_work_only_after: b.not_before ? new Date(b.not_before * 1000).toISOString() : null,
    status: b.status, funder: b.funder, ...(b.paid_to ? { paid_to: b.paid_to } : {}),
  };
}

/** Every bounty, newest first. Open ones only unless all is set. */
export async function listBounties({ all = false, repo = null } = {}) {
  const out = [];
  for (let start = 0; ; start += 50) {
    const pg = await view('page', [start, 50]);
    out.push(...pg.items);
    if (start + 50 >= pg.total) break;
  }
  const now = Date.now() / 1000;
  return out
    .filter((b) => all || (b.status === 'OPEN' && b.deadline > now))
    .filter((b) => !repo || b.track === repo.replace(/^.*\//, ''))
    .map(shape);
}

export async function bountyClaims(id) { return view('claims_of', [String(id)]); }

function account() {
  if (process.env.ETHPQ_PRIVATE_KEY) return createAccount(process.env.ETHPQ_PRIVATE_KEY);
  throw new Error('a claim is signed by the wallet ethpq credited for the PR: set ETHPQ_PRIVATE_KEY, or pass --keystore <file> with ETHPQ_KEYSTORE_PASSWORD set');
}
export async function accountFrom(keystore) {
  if (!keystore) return account();
  if (!process.env.ETHPQ_KEYSTORE_PASSWORD) throw new Error('set ETHPQ_KEYSTORE_PASSWORD to open the keystore');
  const { Wallet } = await import('ethers');
  const w = await Wallet.fromEncryptedJson(fs.readFileSync(keystore, 'utf8'), process.env.ETHPQ_KEYSTORE_PASSWORD);
  return createAccount(w.privateKey);
}

async function gh(path) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'ethpq-check' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await realFetch(`https://api.github.com/repos/${path}`, { headers });
  if (!r.ok) throw new Error(`GitHub ${r.status} for ${path}`);
  return r.json();
}

/**
 * A free look at the PR before paying for a round: merged into research, and the wallet ethpq's bot credited.
 * The round checks all of this again, and the theorem too; this only saves a claim that cannot pass.
 */
export async function precheck(bounty, pr, wallet) {
  const repo = bounty.repo;
  const n = String(pr).match(/(\d+)\/?$/)?.[1];
  if (!n) return { ok: false, reason: `give a PR number or URL in ${repo}` };
  const pull = await gh(`${repo}/pulls/${n}`);
  if (!pull.merged || pull.base?.ref !== 'research') return { ok: false, reason: 'not merged into research: the round would rule NOT_MERGED' };
  const comments = await gh(`${repo}/issues/${n}/comments?per_page=100`);
  const credits = comments
    .filter((c) => c.user?.login === 'github-actions[bot]' && c.user?.type === 'Bot' && c.body.includes('Merged & credited') && c.body.includes(`pr-${n}-`))
    .map((c) => c.body.match(/credited \*\*(\d+) research points\*\* to `?(0x[0-9a-fA-F]{40})/)).filter(Boolean);
  if (credits.length !== 1) return { ok: false, reason: 'no single credit from ethpq\'s bot: the round would rule NOT_MERGED' };
  const credited = credits[0][2].toLowerCase();
  if (credited !== wallet.toLowerCase()) return { ok: false, reason: `ethpq credited ${credited}, not ${wallet}: the round would rule NOT_AUTHOR` };
  if (bounty.new_work_only_after && new Date(pull.merged_at) < new Date(bounty.new_work_only_after)) return { ok: false, reason: 'merged before the bounty asked for new work: the round would rule PRIOR_WORK' };
  return { ok: true, points: Number(credits[0][1]), merged_at: pull.merged_at };
}

/** Claim a bounty with a merged PR. Waits for the round and returns the stored ruling. */
export async function claimBounty(id, pr, { keystore = null, force = false, onStatus = () => {} } = {}) {
  const acct = await accountFrom(keystore);
  const all = await listBounties({ all: true });
  const bounty = all.find((b) => b.id === String(id));
  if (!bounty) throw new Error(`no bounty ${id}`);
  if (bounty.status !== 'OPEN') throw new Error(`bounty ${id} is ${bounty.status}`);
  const n = Number(String(pr).match(/(\d+)\/?$/)?.[1]);
  const final = (await bountyClaims(id)).find((c) => Number(c.pr) === n && c.verdict === 'WEAKENED');
  if (final) return { sent: false, reason: `PR #${n} was already ruled WEAKENED on bounty ${id}, which is final for that PR` };
  if (!force) {
    const pre = await precheck(bounty, pr, acct.address);
    if (!pre.ok) return { sent: false, reason: pre.reason, hint: 'nothing was sent; pass force to send anyway' };
  }
  caller = acct.address;
  const c = createClient({ chain: testnetBradbury, endpoint: RPC, account: acct });
  const q = await c.estimateTransactionFees({});
  const hash = await c.writeContract({ address: CONTRACT, functionName: 'claim', args: [String(id), String(pr)], value: 0n, fees: { distribution: q.distribution, feeValue: q.feeValue } });
  onStatus(`sent ${hash}`);
  let status = '';
  for (let i = 0; i < 90; i++) {
    await sleep(10000);
    try { status = (await reader.getTransaction({ hash })).statusName; } catch {}
    onStatus(status || 'pending');
    if (['ACCEPTED', 'FINALIZED', 'UNDETERMINED', 'CANCELED', 'LEADER_TIMEOUT', 'VALIDATORS_TIMEOUT'].includes(status)) break;
  }
  if (!['ACCEPTED', 'FINALIZED'].includes(status)) {
    return { sent: true, tx: hash, explorer: `${EXPLORER}/tx/${hash}`, status, verdict: 'NONE_STORED',
      why: ['UNDETERMINED', 'CANCELED', 'LEADER_TIMEOUT', 'VALIDATORS_TIMEOUT'].includes(status) ? `the validators did not agree (${status}); nothing was stored or sent` : 'no final answer yet; read it later with: ethpq-check claim-result ' + hash };
  }
  return claimResult(hash, status);
}

/** GEN credited to an address (a paid reward, a reclaimed bounty or a refused value), in wei, not yet withdrawn. */
export async function creditOf(address) { return BigInt(await reader.readContract({ address: CONTRACT, functionName: 'owed_to', args: [String(address).toLowerCase()] })); }

/** Withdraw everything credited to the signer. The transaction pays for its transfer message, or the GEN would not move. */
export async function withdrawCredit({ keystore = null, onStatus = () => {} } = {}) {
  const acct = await accountFrom(keystore);
  const owed = await creditOf(acct.address);
  if (owed <= 0n) return { sent: false, reason: 'nothing is credited to ' + acct.address };
  caller = acct.address;
  const c = createClient({ chain: testnetBradbury, endpoint: RPC, account: acct });
  const { AbiCoder } = await import('ethers');
  const gasLimit = 100000n, maxGasPrice = 1000000000n, budget = gasLimit * maxGasPrice;
  const feeParams = AbiCoder.defaultAbiCoder().encode(['uint256', 'uint256'], [gasLimit, maxGasPrice]);
  const messageAllocations = [{ messageType: 0, onAcceptance: false, recipient: acct.address, budget, feeParams }];
  const q = await c.estimateTransactionFees({ totalMessageFees: budget, messageAllocations });
  const hash = await c.writeContract({ address: CONTRACT, functionName: 'withdraw', args: [], value: 0n, fees: { distribution: q.distribution, feeValue: q.feeValue, messageAllocations } });
  onStatus(`sent ${hash}`);
  let status = '';
  for (let i = 0; i < 120; i++) {
    await sleep(10000);
    try { status = (await reader.getTransaction({ hash })).statusName; } catch {}
    onStatus(status || 'pending');
    if (['FINALIZED', 'UNDETERMINED', 'CANCELED', 'LEADER_TIMEOUT', 'VALIDATORS_TIMEOUT'].includes(status)) break;
  }
  const left = await creditOf(acct.address);
  return { sent: true, tx: hash, explorer: `${EXPLORER}/tx/${hash}`, status, credited_before: String(owed), credited_now: String(left),
    note: left === 0n && status === 'FINALIZED' ? 'withdrawn; the transfer runs on finality' : 'not final yet; check your balance later' };
}

/** The ruling one claim transaction stored itself, read from its own round output and get_claim(id); never another claim's. */
export async function claimResult(hash, status = '') {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(hash))) throw new Error('give a 0x transaction hash');
  const receipt = await reader.request({ method: 'gen_getTransactionReceipt', params: [{ txID: hash }] });
  const own = await ownClaim(receipt, (cid) => view('get_claim', [cid]));
  const ruling = own.ruling || null;
  return {
    sent: true, tx: hash, explorer: `${EXPLORER}/tx/${hash}`, status: status || String(receipt?.statusName || ''),
    verdict: ruling ? ruling.verdict : 'NONE_STORED',
    why: ruling ? ruling.why : `this transaction stored no ruling and sent no reward: ${own.none}`,
    ...(ruling ? { claim: ruling.claim, evidence: ruling.evidence, ...(ruling.verdict === 'PAID' ? { reward_wei: ruling.amount } : {}) } : {}),
  };
}
