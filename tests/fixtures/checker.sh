#!/bin/sh
# Stand-in for atto-borrow-check: shows how the server called it.
command=$1
case "$command" in
capabilities)
  echo '{"schema":"atto-borrow-capabilities-v1","resultSchema":"atto-borrow-check-v1","mirSchema":"atto-borrow-mir-v1","sqlite":true,"diagnostics":[{"code":"E_MOVED","title":"moved"}]}'
  exit 0 ;;
check | verify-mir) schema=atto-borrow-check-v1 input=$(cat) ;;
history) schema=atto-borrow-history-v1 input= ;;
*) exit 2 ;;
esac
case "$input" in
*REFUSE*) echo 'atto-borrow-check: refused' >&2; exit 2 ;;
*GARBAGE*) echo 'not json'; exit 0 ;;
esac
bytes=$(printf %s "$input" | wc -c | tr -d ' ')
printf '{"schema":"%s","args":"%s","bytes":%s,"env":"%s"}\n' "$schema" "$*" "$bytes" "$ATTO_BORROW_LOG$ATTO_BORROW_DB$ATTO_BORROW_LABEL"
exit 1
