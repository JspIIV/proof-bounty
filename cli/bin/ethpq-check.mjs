#!/usr/bin/env node
// ethpq-check: tools for ethpq contributors and their agents.
//
//   ethpq-check bounties [--all] [--repo verified-ethereum] [--json]
//   ethpq-check claim <bountyId> <pr> [--keystore file] [--force] [--json]
//   ethpq-check claim-result <txHash> [--json]
//   ethpq-check withdraw [--keystore file] [--json]
//   ethpq-check mcp                      (an MCP server on stdio: list_bounties, claim_bounty)
//
// Subcommands live in COMMANDS, so other checks can be added beside these.
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; args.splice(i, 1); return true; };
const option = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };

const HELP = `ethpq-check: tools for ethpq contributors and their agents

  bounties [--all] [--repo <track>] [--json]   open GEN bounties on ethpq targets (free reads)
  claim <bountyId> <pr> [--keystore <file>] [--force] [--json]
                                               claim one with your merged PR; signs with ETHPQ_PRIVATE_KEY,
                                               or a keystore whose password is in ETHPQ_KEYSTORE_PASSWORD
  claim-result <txHash> [--json]               only the ruling that claim transaction stored itself,
                                               or NONE_STORED (never another claimant's ruling)
  withdraw [--keystore <file>] [--json]        send yourself the GEN credited to you (a paid reward,
                                               a reclaimed bounty); the transaction pays for its transfer
  mcp                                          run as an MCP server on stdio

Proof Bounty pays when a GenLayer round finds your PR merged, credited by ethpq's bot to your wallet,
free of sorry and axiom, and proving the target as stated.`;

const wrap = (text, width = 96, pad = '    ') => text.replace(/\s+/g, ' ').trim().split(' ').reduce((lines, w) => {
  const last = lines[lines.length - 1];
  if ((last + ' ' + w).trim().length > width) lines.push(w); else lines[lines.length - 1] = (last + ' ' + w).trim();
  return lines;
}, ['']).map((l) => pad + l).join('\n');

const COMMANDS = {
  async bounties() {
    const json = flag('--json'), all = flag('--all'), repo = option('--repo');
    const { listBounties } = await import('../lib/bounties.mjs');
    const list = await listBounties({ all, repo });
    if (json) return console.log(JSON.stringify(list, null, 2));
    if (!list.length) return console.log(all ? 'No bounties yet.' : 'No open bounties right now.');
    for (const b of list) {
      console.log(`#${b.id}  ${b.reward_gen} GEN  ${b.repo}  ${b.status}  until ${b.deadline.slice(0, 16).replace('T', ' ')} UTC`);
      console.log(`    ${b.title}${b.new_work_only_after ? '  (only PRs merged after ' + b.new_work_only_after.slice(0, 10) + ')' : ''}`);
      console.log(wrap(b.target));
      console.log('');
    }
    console.log(`Claim with: ethpq-check claim <id> <your merged PR>`);
  },
  async claim() {
    const json = flag('--json'), force = flag('--force'), keystore = option('--keystore');
    const [id, pr] = args.slice(1);
    if (!id || !pr) throw new Error('usage: ethpq-check claim <bountyId> <pr>');
    const { claimBounty } = await import('../lib/bounties.mjs');
    const res = await claimBounty(id, pr, { keystore, force, onStatus: (s) => { if (!json) process.stderr.write(`  ${s}\n`); } });
    if (json) return console.log(JSON.stringify(res, null, 2));
    if (!res.sent) return console.log(`Not sent: ${res.reason}`);
    console.log(`${res.verdict}: ${res.why}\n${res.explorer}`);
  },
  async 'claim-result'() {
    const json = flag('--json');
    const hash = args[1];
    if (!hash) throw new Error('usage: ethpq-check claim-result <txHash>');
    const { claimResult } = await import('../lib/bounties.mjs');
    const res = await claimResult(hash);
    if (json) return console.log(JSON.stringify(res, null, 2));
    console.log(`${res.verdict}: ${res.why}\n${res.explorer}`);
  },
  async withdraw() {
    const json = flag('--json'), keystore = option('--keystore');
    const { withdrawCredit } = await import('../lib/bounties.mjs');
    const res = await withdrawCredit({ keystore, onStatus: (s) => { if (!json) process.stderr.write(`  ${s}\n`); } });
    if (json) return console.log(JSON.stringify(res, null, 2));
    if (!res.sent) return console.log(`Not sent: ${res.reason}`);
    console.log(`${res.status}: ${res.note}\n${res.explorer}`);
  },
  async mcp() { await import('../lib/mcp.mjs'); },
};

const cmd = args[0];
if (!cmd || cmd === 'help' || flag('--help') || !COMMANDS[cmd]) {
  console.log(HELP);
  process.exit(cmd && cmd !== 'help' ? 1 : 0);
}
COMMANDS[cmd]().catch((e) => { console.error(`ethpq-check ${cmd}: ${e.message || e}`); process.exitCode = 1; });
