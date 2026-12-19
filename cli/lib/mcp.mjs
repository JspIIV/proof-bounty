// ethpq-check as an MCP server on stdio: newline-delimited JSON-RPC 2.0, no dependencies beyond the bounty client.
// stdout carries protocol messages only; anything else goes to stderr.
import readline from 'readline';
import { listBounties, claimBounty, claimResult, withdrawCredit, CONTRACT } from './bounties.mjs';

const TOOLS = [
  {
    name: 'list_bounties',
    description: 'Open GEN bounties on ethpq research targets (MuncleUscles/verified-ethereum, keccak-proving, pq-evm-blueprints). Each has the exact target a merged Lean proof must prove, the repo, the reward and the deadline. Free to call. Looking for ethpq work? Call this first.',
    inputSchema: { type: 'object', properties: {
      repo: { type: 'string', description: 'only this track, e.g. verified-ethereum' },
      all: { type: 'boolean', description: 'include paid, reclaimed and expired bounties' },
    } },
  },
  {
    name: 'claim_bounty',
    description: 'Claim a bounty with a PR that ethpq merged into research and credited to your wallet. A free GitHub precheck runs first and nothing is sent if the claim cannot pass. Otherwise one GenLayer round reads GitHub and rules PAID (the reward is credited to you; withdraw it with withdraw_credit), NOT_MERGED, NOT_AUTHOR, PRIOR_WORK or WEAKENED. Signs with ETHPQ_PRIVATE_KEY from the server environment. Takes one to three minutes.',
    inputSchema: { type: 'object', required: ['bounty_id', 'pr'], properties: {
      bounty_id: { type: 'string' }, pr: { type: 'string', description: 'PR number or GitHub URL in the bounty\'s repo' },
      force: { type: 'boolean', description: 'send even if the precheck says it would fail' },
    } },
  },
  {
    name: 'claim_result',
    description: 'The ruling one claim transaction stored itself, read from that transaction\'s own round output and get_claim(id). Never another claimant\'s ruling: if the transaction stored none (the bounty was already closed, or the validators did not agree), it says NONE_STORED. Free to call.',
    inputSchema: { type: 'object', required: ['tx'], properties: { tx: { type: 'string', description: 'the 0x hash of the claim transaction' } } },
  },
];

TOOLS.push({
  name: 'withdraw_credit',
  description: 'Send the signer the GEN credited to it by Proof Bounty (a PAID reward or a reclaimed bounty). The transaction pays for its own transfer message, which runs when it is final. Signs with ETHPQ_PRIVATE_KEY. Takes a few minutes.',
  inputSchema: { type: 'object', properties: {} },
});

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const text = (obj, isError = false) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }], ...(isError ? { isError: true } : {}) });

async function call(name, a = {}) {
  if (name === 'list_bounties') return text({ contract: CONTRACT, bounties: await listBounties({ all: !!a.all, repo: a.repo || null }) });
  if (name === 'claim_bounty') return text(await claimBounty(a.bounty_id, a.pr, { force: !!a.force }));
  if (name === 'claim_result') return text(await claimResult(a.tx));
  if (name === 'withdraw_credit') return text(await withdrawCredit());
  throw new Error(`unknown tool ${name}`);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); }
  const { id, method, params } = msg;
  if (id === undefined) return; // a notification
  try {
    if (method === 'initialize') return reply(id, { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ethpq-check', version: '0.1.0' } });
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: TOOLS });
    if (method === 'tools/call') {
      try { return reply(id, await call(params?.name, params?.arguments)); } catch (e) { return reply(id, text({ error: String(e.message || e) }, true)); }
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
  } catch (e) { send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } }); }
});
