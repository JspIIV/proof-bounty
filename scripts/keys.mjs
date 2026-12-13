// The proof's two signers, from local keystores. The password comes only from the PCHG environment variable.
import { Wallet } from 'ethers';
import fs from 'fs'; import os from 'os'; import path from 'path';
export async function signer(name) {
  if (!process.env.PCHG) { console.error('set PCHG to the keystore password'); process.exit(1); }
  return Wallet.fromEncryptedJson(fs.readFileSync(path.join(os.homedir(), '.genlayer', 'keystores', name + '.json'), 'utf8'), process.env.PCHG);
}
