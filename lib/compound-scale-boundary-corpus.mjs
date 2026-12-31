// Candidate source fixtures derived from the scale-bounds and signed-quotient SMT models.
// Separate from the 36-case corpus; no backend promotion or strict-profile admission.
const MAX=(1n<<63n)-1n;
const factors=Object.freeze([2n,3n,5n,7n,8n,10n,1000n,1000000n]);
const rows=[];
const value=decimal=>({kind:'value',decimal:String(decimal)});
const deny=category=>({kind:'diagnostic',category});
for(const f of factors){
  const prefix='define dimension Length; define unit Meter: Length; define dimension Time; define unit Second: Time; define dimension Velocity = Length / Time; define unit Speed: Velocity; define unit ScaledSpeed: Velocity = Speed * '+f+'; type Positive = int where self > 0; ';
  const upper=MAX/f;
  const add=(id,expression,expected)=>rows.push(Object.freeze({
    source:'generated-scale-'+f+'-'+id+'.atto',
    text:prefix+'pub fnc main() -> int { return '+expression+'; }\n',
    expected:Object.freeze(expected)
  }));
  add('upper',upper+'<ScaledSpeed>.to_unit<Speed>()/1<Speed>',value(upper*f));
  add('upper-plus-one',(upper+1n)+'<ScaledSpeed>.to_unit<Speed>()/1<Speed>',deny('E_UNIT_RANGE'));
  add('exact-down',upper*f+'<Speed>.to_unit<ScaledSpeed>()/1<ScaledSpeed>',value(upper));
  add('inexact-down',(upper*f-1n)+'<Speed>.to_unit<ScaledSpeed>()/1<ScaledSpeed>',deny('E_UNIT_INEXACT'));
  // Signed runtime division, not literal-only to_unit conversion.
  add('negative-truncate','(-'+(f+1n)+'<Speed>)/'+f+'<Speed>',value(-1n));
  add('positive-truncate',(f+1n)+'<Speed>/'+f+'<Speed>',value(1n));
}
export const compoundScaleBoundaryCases=Object.freeze(rows);
