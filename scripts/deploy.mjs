// Deploy Proof Bounty on GenLayer Bradbury. It takes no arguments.
//   PCHG=... PADV=... node scripts/deploy.mjs   (padv deploys and funds)
import fs from 'fs'; import path from 'path'; import url from 'url';
import { client, fees, EXPLORER } from './net.mjs';
import { signer } from './keys.mjs';

const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const w = await signer('padv', 'PADV');
const c = client(w.privateKey);
const code = fs.readFileSync(path.join(ROOT, 'contracts', 'proof-bounty.py'), 'utf8');
const hash = await c.deployContract({ code, args: [], fees: await fees(c) });
console.log('deploy tx', hash);
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 10000));
  const tx = await c.getTransaction({ hash });
  if (['ACCEPTED', 'FINALIZED'].includes(tx.statusName)) {
    if (tx.txExecutionResultName !== 'FINISHED_WITH_RETURN') { console.error('deploy failed', tx.txExecutionResultName); process.exit(1); }
    const address = tx.txDataDecoded?.contractAddress || tx.recipient;
    fs.writeFileSync(path.join(ROOT, 'deployment.json'), JSON.stringify({ network: 'genlayer testnet bradbury phase 3', address, tx: hash, deployer: w.address, deployed_at: new Date().toISOString(), explorer: EXPLORER + '/address/' + address }, null, 2));
    console.log('Proof Bounty', address);
    process.exit(0);
  }
}
console.error('deploy did not finish'); process.exit(1);
