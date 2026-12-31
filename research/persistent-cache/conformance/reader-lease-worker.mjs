// Fixture worker: flock must hold a shared lock for this process's lifetime.
import {quotaLoad} from './quota-store.mjs';
import {fixture} from './fixture.mjs';
const [root,n]=process.argv.slice(2);
const f=fixture(Number(n));
const bytes=quotaLoad(root,f.expected);
if(!bytes?.equals(f.artifact))throw Error('reader did not obtain expected artifact');
console.log('READY');
process.stdin.resume();
// Holding stdin open represents an active reader lease. SIGKILL releases flock.
