// Exact signed-i64 stdout oracle for Forge's native scalar CLI. No execution attestation.
export function requireForgeGuestOutput(expected, status, stdout, stderr) {
  if (typeof expected !== "string" || !/^(0|-?[1-9][0-9]*)$/.test(expected)) throw Error("noncanonical i64 oracle");
  const n=BigInt(expected);
  if (n < -(1n<<63n) || n >= (1n<<63n)) throw Error("i64 oracle out of range");
  if (status !== 0 || stdout !== expected+"\n" || stderr !== "") throw Error("Forge native guest result mismatch");
  return expected;
}
