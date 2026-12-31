// Portable fixture format: label, expectation, five UTF-16LE/base64 scalars,
// and two comma-separated lists. '-' denotes an empty list. No normalization.
const enc=s=>Buffer.from(s,'utf16le').toString('base64');
const seq=a=>a.length?a.map(enc).join(','):'-';
const row=(label,ok,x)=>console.log([label,ok?'OK':'ERR',enc(x.packageInstance),enc(x.scopeKind),enc(x.scope),seq(x.enclosing),enc(x.kind),enc(x.name),seq(x.overload)].join('\t'));
const base={packageInstance:'workspace:shop',scopeKind:'namespace',scope:'net.http',enclosing:[],kind:'function',name:'send',overload:[]};
const kinds=['function','method','constructor','type','field','actor','constant'];
const unicode=['é','e\u0301','😀','中','a:b','_','𐀀','\u0080'];
const invalid=[{scopeKind:'namespace',scope:'a..b'},{scopeKind:'namespace',scope:'.a'},{scopeKind:'namespace',scope:'a.'},{scopeKind:'namespace',scope:'1x'},{scopeKind:'namespace',scope:'a.é'},{scopeKind:'module'},{scopeKind:'file',scope:'../a.atto'},{scopeKind:'file',scope:'a//b.atto'},{scopeKind:'file',scope:'a\\b.atto'},{scopeKind:'file',scope:'a:b.atto'},{scopeKind:'file',scope:'a.txt'},{packageInstance:''},{name:''},{kind:'unknown'},{name:'\ud800'},{name:'\udc00'},{overload:['\ud800']},{enclosing:['']},{name:'a\0b'},{packageInstance:'é'.repeat(257)},{name:'😀'.repeat(129)},{overload:Array(129).fill('x')},{enclosing:['é'.repeat(2049)]}];
for(let i=0;i<2048;i++){
 const x={...base,packageInstance:'workspace:p'+(i%31),scopeKind:i%2?'file':'namespace',scope:i%2?'src/u'+(i%17)+'.atto':'ns.u'+(i%17),kind:kinds[i%7],name:'n'+i+unicode[i%8],enclosing:i%3?['outer',unicode[(i>>3)%8]]:[],overload:i%5?['T'+(i%11),unicode[(i>>4)%8]]:[]};
 row('valid-'+i,true,x);row('invalid-'+i,false,{...x,...invalid[i%invalid.length]});
}
const edge=[['pkg-512',true,{packageInstance:'é'.repeat(256)}],['pkg-513',false,{packageInstance:'é'.repeat(256)+'x'}],['name-512',true,{name:'😀'.repeat(128)}],['name-513',false,{name:'😀'.repeat(128)+'x'}],['field-4096',true,{overload:['é'.repeat(2048)]}],['field-4097',false,{overload:['é'.repeat(2048)+'x']}],['list-128',true,{overload:Array(128).fill('x')}],['list-129',false,{overload:Array(129).fill('x')}],['scope-4095',true,{scope:'a.'.repeat(2047)+'a'}],['scope-4097',false,{scope:'a.'.repeat(2048)+'a'}],['namespace-control',false,{scope:'a\nb'}],['file-unicode',true,{scopeKind:'file',scope:'src/😀.atto'}],['file-dot',false,{scopeKind:'file',scope:'src/./a.atto'}],['file-trailing',false,{scopeKind:'file',scope:'a.atto/'}],['file-absolute',false,{scopeKind:'file',scope:'/a.atto'}],['field-del',false,{overload:['\x7f']}],['field-c1',true,{overload:['\u0085']}],['paired-surrogate',true,{name:'\ud83d\ude00'}],['unpaired-high',false,{name:'\ud83d'}],['unpaired-low',false,{name:'\ude00'}]];
for(const [label,ok,patch] of edge)row(label,ok,{...base,...patch});
