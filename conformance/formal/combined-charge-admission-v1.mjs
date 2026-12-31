import assert from 'node:assert/strict';
let states=0,accepted=0;
for(let a=-1;a<=15;a++)for(let b=-1;b<=15;b++)for(let r=-1;r<=15;r++)for(let l=-1;l<=15;l++){
 const guard=a>=0&&b>=0&&r>=0&&l>=0&&a<=l&&b<=l-a&&r<=l-a-b;
 const expected=a>=0&&b>=0&&r>=0&&l>=0&&a+b+r<=l;
 assert.equal(guard,expected);states++;accepted+=Number(guard);
}
console.log(JSON.stringify({states,accepted}));
