// Source-free admission oracle; not a runtime or guest compiler.
export function admit(s, request, fault = null) {
  if (!request.explicit || request.ambiguous || request.kind !== "SupervisorRef")
    return "COMPILE_REJECT";
  if (!s.open || !request.authenticated || request.domain !== s.domain ||
      request.id !== s.id || request.generation !== s.generation ||
      s.children.has(request.child) || s.children.size >= s.quota ||
      s.credits <= 0) return "REJECT";
  // Abstract atomic transition: no external observer sees partial state.
  if (fault === "cancel" || fault === "allocation") return "ROLLBACK";
  s.children.add(request.child);
  s.credits--;
  return "ADMIT";
}
export function shutdown(s) {
  s.open = false;
  const retired = [...s.children];
  s.credits += retired.length;
  s.children.clear();
  return retired;
}

// Multi-supervisor reference domain. Ownership is global, not per registry.
export function createDomain() {
  const owners = new Map();
  const supervisors = new Map();
  return {
    register(s) {
      if (supervisors.has(s.id) || s.children.size !== 0) throw Error("invalid registration");
      supervisors.set(s.id,s);
    },
    admit(request,fault=null) {
      const s=supervisors.get(request.id);
      if (!s || owners.has(request.child)) return "REJECT";
      const result=admit(s,request,fault);
      if(result==="ADMIT") owners.set(request.child,s.id);
      return result;
    },
    shutdown(id) {
      const s=supervisors.get(id);
      if(!s) throw Error("unknown supervisor");
      for(const child of shutdown(s)) owners.delete(child);
    },
    replace(id,generation) {
      const s=supervisors.get(id);
      if(!s || !s.open || !Number.isSafeInteger(generation) || generation<=s.generation) throw Error("invalid generation");
      s.generation=generation;
    },
    snapshot() { return [...owners.entries()]; }
  };
}
