// The proof's signers, from local keystores. Each password comes only from an environment variable: PCHG unless named.
import { Wallet } from 'ethers';
import fs from 'fs'; import os from 'os'; import path from 'path';
export async function signer(name, env = 'PCHG') {
  if (!process.env[env]) { console.error(`set ${env} to the ${name} keystore password`); process.exit(1); }
  return Wallet.fromEncryptedJson(fs.readFileSync(path.join(os.homedir(), '.genlayer', 'keystores', name + '.json'), 'utf8'), process.env[env]);
}
