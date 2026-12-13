// Send the claimant a little GEN for fees, from pchg, on GenLayer Chain.
//   PCHG=... node scripts/fund.mjs 0xto 0.2
import { JsonRpcProvider, parseEther } from 'ethers';
import { CHAIN } from './net.mjs';
import { signer } from './keys.mjs';
const w = (await signer('pchg')).connect(new JsonRpcProvider(CHAIN));
const tx = await w.sendTransaction({ to: process.argv[2], value: parseEther(process.argv[3] || '0.2') });
console.log('fund tx', tx.hash);
console.log('status', (await tx.wait()).status);
