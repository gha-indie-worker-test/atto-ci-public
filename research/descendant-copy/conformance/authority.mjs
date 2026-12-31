// Bounded abstract direct-child ownership reference, not a compiler or allocator.
// Each root has two distinct mutable child slots. IDs are private and never reused.
export class Authority {
  #roots; #groups; #next; #generation; #limit;
  constructor(limit=12) {
    if(!Number.isSafeInteger(limit)||limit<0)throw new TypeError('limit');
    this.#roots=[null,null,null];this.#groups=new Map();this.#next=0;this.#generation=[0,0,0];this.#limit=limit;
  }
  clone(){const x=new Authority(this.#limit);x.#roots=this.#roots.map(r=>r&&{g:r.g,slots:[...r.slots]});x.#groups=new Map([...this.#groups].map(([k,v])=>[k,{...v}]));x.#next=this.#next;x.#generation=[...this.#generation];return x;}
  #index(i){return Number.isInteger(i)&&i>=0&&i<3;}
  #slot(s){return s===0||s===1;}
  token(i){return this.#index(i)&&this.#roots[i]?Object.freeze({i,g:this.#roots[i].g}):null;}
  #root(t){return t&&this.#index(t.i)&&this.#roots[t.i]?.g===t.g?this.#roots[t.i]:null;}
  #canCreate(i,n){return this.#index(i)&&!this.#roots[i]&&this.#generation[i]<this.#limit&&n<=this.#limit-this.#next;}
  #new(value){const id=++this.#next;this.#groups.set(id,{value,refs:1});return id;}
  #release(id){const group=this.#groups.get(id);if(--group.refs===0)this.#groups.delete(id);}
  #install(i,slots){this.#roots[i]={g:++this.#generation[i],slots};return true;}
  create(i){if(!this.#canCreate(i,2))return false;return this.#install(i,[this.#new(0),this.#new(1)]);}
  copy(t,i,deep){const r=this.#root(t);if(!r||typeof deep!=='boolean'||!this.#canCreate(i,deep?2:0))return false;
    const slots=r.slots.map(id=>{const g=this.#groups.get(id);if(deep)return this.#new(g.value);g.refs++;return id;});return this.#install(i,slots);}
  detach(t,s,value){const r=this.#root(t);if(!r||!this.#slot(s)||!Number.isSafeInteger(value)||this.#next===this.#limit)return false;
    const old=r.slots[s];r.slots[s]=this.#new(value);this.#release(old);return true;}
  write(t,s,value){const r=this.#root(t);if(!r||!this.#slot(s)||!Number.isSafeInteger(value))return false;const g=this.#groups.get(r.slots[s]);if(g.refs!==1)return false;g.value=value;return true;}
  drop(t){const r=this.#root(t);if(!r)return false;for(const id of r.slots)this.#release(id);this.#roots[t.i]=null;return true;}
  // Diagnostic state includes counts; never exposes internal references.
  inspect(){const labels=new Map();const roots=this.#roots.map(r=>r&&r.slots.map(id=>{if(!labels.has(id))labels.set(id,labels.size);const g=this.#groups.get(id);return [labels.get(id),g.value,g.refs];}));
    if(labels.size!==this.#groups.size)throw Error('orphan group');return {roots,generation:[...this.#generation],next:this.#next};}
}
