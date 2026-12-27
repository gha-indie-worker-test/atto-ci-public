// ELF guest-object undefined symbol inventory. Fail closed on unexpected
// dependencies; reviewed libc output/termination is not allocation evidence
// for libc internals. This is not process-wide allocator tracing.
export function auditNativeScalarImports(text,route){
  if(!['llvm','forge'].includes(route)||typeof text!=='string')throw Error('invalid object inventory');
  const allow=route==='llvm'?new Set():new Set([
    'printf','fprintf','fputs','fwrite','puts','stderr','exit',
    // Fortified libc variants of the same reviewed output boundaries.
    '__printf_chk','__fprintf_chk',
    // Keep distro stack hardening enabled; failure paths are host boundaries.
    '__gxx_personality_v0','_Unwind_Resume','__stack_chk_fail'
  ]);
  const symbols=[];
  for(const line of text.split('\n')){
    if(!line.trim())continue;
    const m=/^\s*([Uw])\s+([A-Za-z0-9_.$]+)\s*$/.exec(line);
    if(!m)throw Error('unexpected nm record '+line);
    if(!allow.has(m[2]))throw Error('unreviewed external dependency '+m[2]);
    symbols.push(m[2]);
  }
  if(new Set(symbols).size!==symbols.length)throw Error('duplicate object symbol');
  return symbols.sort();
}
