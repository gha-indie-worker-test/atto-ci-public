// Independent graph oracle: shared object identity, no stored reference counts.
export class Oracle {
 constructor(limit=12){this.limit=limit;this.roots=[null,null,null];this.gen=[0,0,0];this.next=0;}
 clone(){const x=new Oracle(this.limit),m=new Map();x.gen=[...this.gen];x.next=this.next;x.roots=this.roots.map(r=>r&&r.map(o=>{if(!m.has(o))m.set(o,{v:o.v});return m.get(o);}));return x;}
 valid(i){return Number.isInteger(i)&&i>=0&&i<3;}
 token(i){return this.valid(i)&&this.roots[i]?{i,g:this.gen[i]}:null;}
 root(t){return t&&this.valid(t.i)&&this.gen[t.i]===t.g?this.roots[t.i]:null;}
 alloc(v){this.next++;return {v};}
 room(i,n){return this.valid(i)&&this.roots[i]===null&&this.gen[i]<this.limit&&this.next+n<=this.limit;}
 install(i,r){this.gen[i]++;this.roots[i]=r;return true;}
 create(i){return this.room(i,2)&&this.install(i,[this.alloc(0),this.alloc(1)]);}
 copy(t,i,deep){const r=this.root(t);if(!r||typeof deep!=='boolean'||!this.room(i,deep?2:0))return false;return this.install(i,deep?r.map(o=>this.alloc(o.v)):[...r]);}
 detach(t,s,v){const r=this.root(t);if(!r||!(s===0||s===1)||!Number.isSafeInteger(v)||this.next>=this.limit)return false;r[s]=this.alloc(v);return true;}
 write(t,s,v){const r=this.root(t);if(!r||!(s===0||s===1)||!Number.isSafeInteger(v))return false;const o=r[s];if(this.roots.flatMap(x=>x||[]).filter(x=>x===o).length!==1)return false;o.v=v;return true;}
 drop(t){if(!this.root(t))return false;this.roots[t.i]=null;return true;}
 inspect(){const labels=new Map(),all=this.roots.flatMap(x=>x||[]);return {roots:this.roots.map(r=>r&&r.map(o=>{if(!labels.has(o))labels.set(o,labels.size);return [labels.get(o),o.v,all.filter(x=>x===o).length];})),generation:[...this.gen],next:this.next};}
}
