// GEN balances of the addresses the proof uses, read from GenLayer Chain. No keys.
//   node scripts/balances.mjs 0xabc... 0xdef...
import { JsonRpcProvider, formatEther } from 'ethers';
import { CHAIN } from './net.mjs';
const p = new JsonRpcProvider(CHAIN);
for (const a of process.argv.slice(2)) console.log(a, formatEther(await p.getBalance(a)), 'GEN');
