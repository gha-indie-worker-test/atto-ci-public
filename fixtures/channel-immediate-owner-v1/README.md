# Immediate channel ownership and drain

The actual source guest uses a bounded channel of owned arrays. It tests
Accepted, Full with the recovered value and exactly one ordinary write retry,
Closed with the recovered value, the ordered drain of committed values,
instantaneous buffered depth and the typed closed/drained read failure.
A zero exit is required. Backend provider tests must additionally establish
original object identity and atomic close/write/read/select races.
