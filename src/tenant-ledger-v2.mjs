// Trusted-host reference, NOT a sandbox, runtime or concurrent implementation.
export const dimensions = Object.freeze(['cpu','memory','operations','messages','handles','timers','generations']);
const zeros = () => Object.fromEntries(dimensions.map(k => [k,0]));
const checked = input => {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype || Reflect.ownKeys(input).some(k => !dimensions.includes(k))) throw Error('invalid vector');
  const out = zeros();
  for (const k of dimensions) {
    if (!Object.hasOwn(input,k)) continue;
    const d = Object.getOwnPropertyDescriptor(input,k);
    if (!Object.hasOwn(d,'value') || !Number.isSafeInteger(d.value) || d.value < 0) throw Error('invalid quantity');
    out[k] = d.value;
  }
  return out;
};
const fits = (used, extra, max) => dimensions.every(k => extra[k] <= max[k]-used[k]);
const add = (used, delta) => {for (const k of dimensions) used[k] += delta[k];};
const release = (used, delta, cpu) => {for (const k of dimensions) used[k] -= delta[k]-(k==='cpu'?cpu:0);};
export class Ledger {
  #limit; #used=zeros(); #tenants=new Map(); #tickets=new Map(); #maxTenants; #maxTickets; #cpuEpoch=0;
  constructor(limit,{maxTenants=32,maxTickets=128}={}) {
    if (![maxTenants,maxTickets].every(n=>Number.isSafeInteger(n)&&n>0)) throw Error('invalid capacity');
    this.#limit=checked(limit); this.#maxTenants=maxTenants; this.#maxTickets=maxTickets;
  }
  create(limit) {
    const max=checked(limit);
    if (this.#tenants.size>=this.#maxTenants || !fits(zeros(),max,this.#limit)) return null;
    const tenant=Object.freeze({}); this.#tenants.set(tenant,{limit:max,used:zeros(),open:true,count:0}); return tenant;
  }
  reserve(tenant,request) {
    const delta=checked(request), t=this.#tenants.get(tenant);
    if (!t?.open || this.#tickets.size>=this.#maxTickets || !dimensions.some(k=>delta[k]>0) || !fits(t.used,delta,t.limit) || !fits(this.#used,delta,this.#limit)) return null;
    const ticket=Object.freeze({});
    add(t.used,delta); add(this.#used,delta); t.count++;
    this.#tickets.set(ticket,{tenant,delta,state:'reserved'}); return ticket;
  }
  commit(tenant,ticket) {
    const e=this.#tickets.get(ticket), t=this.#tenants.get(tenant);
    if (!t?.open || e?.tenant!==tenant || e.state!=='reserved') return false;
    e.state='committed'; return true;
  }
  cancel(tenant,ticket) {
    const e=this.#tickets.get(ticket);
    if (e?.tenant!==tenant || !e || e.state==='cancelling') return false;
    e.state='cancelling'; return true;
  }
  close(tenant) {
    const t=this.#tenants.get(tenant); if(!t?.open) return false;
    t.open=false;
    for(const e of this.#tickets.values()) if(e.tenant===tenant) e.state='cancelling';
    return true;
  }
  // Called only by trusted physical-retirement authority; boolean is abstract.
  settle(tenant,ticket,{retired,consumedCpu}={}) {
    const t=this.#tenants.get(tenant),e=this.#tickets.get(ticket);
    if(!t || !e || e.tenant!==tenant || e.state==='reserved' || retired!==true || !Number.isSafeInteger(consumedCpu) || consumedCpu<0 || consumedCpu>e.delta.cpu) return false;
    release(t.used,e.delta,consumedCpu); release(this.#used,e.delta,consumedCpu);
    this.#tickets.delete(ticket); t.count--; return true;
  }
  destroy(tenant) {
    const t=this.#tenants.get(tenant); if(!t || t.open || t.count!==0) return false;
    // Cumulative CPU remains charged to host even after tenant destruction.
    this.#tenants.delete(tenant); return true;
  }
  // Trusted scheduler calls only after the real budget window expires.
  // Keep the full CPU reservation of every outstanding ticket, even cancelling ones.
  advanceCpuWindow(expectedEpoch) {
    if (expectedEpoch!==this.#cpuEpoch || this.#cpuEpoch===Number.MAX_SAFE_INTEGER) return false;
    this.#used.cpu=0;
    for (const t of this.#tenants.values()) t.used.cpu=0;
    for (const e of this.#tickets.values()) {
      this.#used.cpu+=e.delta.cpu;
      this.#tenants.get(e.tenant).used.cpu+=e.delta.cpu;
    }
    this.#cpuEpoch++; return true;
  }
  cpuEpoch() {return this.#cpuEpoch;}
  usage(tenant) {const t=this.#tenants.get(tenant); return t?{...t.used}:null;}
  hostUsage() {return {...this.#used};}
}
