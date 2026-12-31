// Conservative move-origin abstraction for reachable control-flow joins.
// Reference model only: not a compiler dataflow implementation.
// null = definitely live; positive integer = definitely moved at that site;
// "unknown" = may be moved, but no single exact origin is established.
function valid(x) {
  return x === null || x === "unknown" || (Number.isSafeInteger(x) && x > 0);
}
export function joinMoveOrigins(a, b) {
  if (!valid(a) || !valid(b)) throw new TypeError("invalid move origin");
  return a === b ? a : "unknown";
}
export function moveOriginFact(state) {
  if (!valid(state)) throw new TypeError("invalid move origin");
  return {denyAccess: state !== null, relatedOrigin: typeof state === "number" ? state : null};
}
