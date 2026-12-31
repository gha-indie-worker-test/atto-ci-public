import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVC } from '../formal/cbc-affine-vc-v1.mjs';

const base = {version:1,theory:'affine-int-ge0',id:'CBC.affine.generated',variables:['x','y']};
const strings = row => row.map(String);

test('5625 certificates, 5625 corrupted certificates, independent bounded oracle', () => {
  let count = 0, points = 0;
  for(let a=-2;a<=2;a++) for(let b=-2;b<=2;b++)
  for(let c=-2;c<=2;c++) for(let d=-2;d<=2;d++) {
    const rows = [[1,a,b],[2,c,d]];
    for(let w=0;w<=2;w++) for(let z=0;z<=2;z++) {
      const goal = [w+2*z,w*a+z*c,w*b+z*d];
      const vc = {...base,assumptions:rows.map(strings),goal:strings(goal)};
      const cert = {kind:'combination',witness:['0','0'],weights:strings([w,z])};
      assert.equal(checkVC(vc,cert).status,'PROVEN');
      assert.equal(checkVC({...vc,goal:strings([goal[0]-1,goal[1],goal[2]])},cert).status,'INVALID');
      for(let x=-4;x<=4;x++) for(let y=-4;y<=4;y++) {
        if(1+a*x+b*y>=0 && 2+c*x+d*y>=0) assert.ok(goal[0]+goal[1]*x+goal[2]*y>=0);
        points++;
      }
      count++;
    }
  }
  assert.equal(count,5625);
  assert.equal(points,455625);
});

test('canonical token and shape regressions', () => {
  const vc = {...base,assumptions:[['0','1','0']],goal:['0','1','0']};
  const cert = {kind:'combination',witness:['0','0'],weights:['1']};
  for(const invalid of [
    {...vc,id:'CBC.bad\n'},
    {...vc,variables:['x','y\n']},
    {...vc,variables:['x',,]},
    {...vc,goal:['0','1\n','0']},
    {...vc,goal:['-0','1','0']},
    {...vc,goal:['0','+1','0']},
    {...vc,goal:['0',' 1','0']},
  ]) assert.equal(checkVC(invalid,cert).status,'INVALID');
  assert.equal(checkVC(vc,{...cert,weights:['1\n']}).status,'INVALID');
  assert.equal(checkVC(vc,{...cert,witness:['0\n','0']}).status,'INVALID');
});
