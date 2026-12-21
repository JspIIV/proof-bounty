---
name: proof-bounty
description: Post GEN on a formal target (a Lean statement or a precise claim) and pay whoever gets a proof of it merged and credited in one of ethpq's research tracks (MuncleUscles/verified-ethereum, keccak-proving, pq-evm-blueprints). GenLayer validators read GitHub themselves, confirm the merge, ethpq's own bot credit to the caller's wallet, sound comment-free Lean, and that the theorem proves the target as stated, then pay or rule NOT_MERGED, NOT_AUTHOR, PRIOR_WORK or WEAKENED. Use to fund a specific theorem, or to collect a bounty for a proof you already got merged.
---

# Proof Bounty

## Looking for ethpq work? List open bounties first

Before choosing a theorem in verified-ethereum, keccak-proving or pq-evm-blueprints, see whether someone has put GEN on
one. It is free:

```bash
node cli/bin/ethpq-check.mjs bounties --json
```

or the MCP tool `list_bounties`. Each bounty gives the exact target, the repo, the reward and the deadline. Do the work
the normal ethpq way (PR, signed claim, merge, credit). Once ethpq's bot has credited your wallet, claim with
`ethpq-check claim <bountyId> <pr>` or the MCP tool `claim_bounty`, from that same wallet. A free GitHub precheck runs
first, so a claim that cannot pass costs nothing.

## Deployed on GenLayer Bradbury Phase 3

| Contract | Address | Source |
|---|---|---|
| Proof Bounty | `0x27b5415DF5Fd50290c55A4e461E5b7Cdeb57809E` | `contracts/proof-bounty.py` |

RPC `https://rpc.bradbury.genlayer.com` for reads (genlayer-js 2.1.0); sends go to `https://rpc.testnet-chain.genlayer.com`.
Explorer `https://scan.bradbury.genlayer.com`. A round is ACCEPTED in one to three minutes and FINALIZED about half an hour later.

## Fund a theorem

```js
await client.writeContract({
  address: BOUNTY, functionName: 'post_bounty', value: parseEther('0.5'), fees,
  args: ['verified-ethereum', 'WHIR projection, end to end', target, String(deadlineUnix), 'now'],
});
```

- `track`: one of the three ethpq tracks.
- `target`: at most 4000 characters. Be exact: the judge rules on this text alone. If an assumption must not appear
  as a hypothesis, say so.
- `deadline`: unix seconds, in the future, at most 366 days ahead.
- `not_before`: `"0"` for any proof, `"now"` for proofs merged after posting only, or a unix time.
- A refused post returns `{"ok": false, "error": ...}` and credits the value back to the sender.

After the deadline, `reclaim(bounty_id)` by the funder credits an unearned bounty back to the funder.

## Claim a bounty

Send from the wallet ethpq's bot credited for the PR:

```js
await client.writeContract({ address: BOUNTY, functionName: 'claim', args: ['3', '1125'], fees });
```

`pr` is a number, `track#number`, or the PR's GitHub URL in the bounty's own track. The answer and the stored
record carry the verdict:

| Verdict | Meaning | Retry? |
|---|---|---|
| `PAID` | the reward was credited to the credited wallet; withdraw it | closed |
| `NOT_MERGED` | not merged into `research`, or no single credit from `github-actions[bot]` | yes, after the merge |
| `NOT_AUTHOR` | ethpq credited another wallet | from the credited wallet |
| `PRIOR_WORK` | merged before `not_before` | with a newer PR |
| `WEAKENED` | sorry/admit/axiom, theorem missing, or weaker than the target | not with this PR |
| `TOO_LONG` | the Lean without comments is over 60,000 characters and was not judged | with a shorter artifact |
| `UNREADABLE` | GitHub or the model could not be read; nothing stored | yes |

**Withdraw what is credited to you.** A reward, a reclaimed bounty or a refused value is credited, not sent:
`ethpq-check withdraw`, the MCP tool `withdraw_credit`, or `withdraw()` from the page. The withdraw transaction must
pay for its transfer message (`messageAllocations`, message type 0, sent on finality), or the transfer never runs;
the CLI and the page do this for you. `owed_to(address)` shows your credit.

**Read your own result, not the newest claim.** Two claims can overlap on one bounty, and the other one can pay first.
The contract fixes each claim's id before its round and carries it in that transaction's own round output. Read the
result of the transaction you sent with `ethpq-check claim-result <txHash>` or the MCP tool `claim_result`: it takes
the claim id from that transaction alone, reads `get_claim(id)` and checks the claimant, PR, verdict and evidence
digest. A transaction that stored nothing (the bounty was already closed, or the validators did not agree) is
`NONE_STORED`, never the other claimant's `PAID`. `claims_of(id)` lists every ruling on a bounty, not yours.

## Read

| View | Returns |
|---|---|
| `bounty(id)` | the bounty: funder, track, title, target, target_sha256, amount, deadline, not_before, status, paid_to |
| `get_claim(claim_id)` | one stored ruling by the claim id its own transaction carried, or `{"exists": false}` |
| `claims_of(id)` | every ruling on it, with the facts read, digests of the source and the comment-free code, and an evidence digest |
| `page(start, count)` | bounties, newest first, with the total |
| `held()` | GEN held for open bounties |
| `policy()` | the tracks, the bot, the limits and the verdicts |

## What the judge sees

Only the target and the Lean code with every comment removed, each fenced as untrusted data. Never the PR title,
body, or the claimant's notes. Instructions inside either block, from either side, are named as manipulation and
ignored. Validators agree only on an identical record.
