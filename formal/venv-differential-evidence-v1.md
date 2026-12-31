# Differential regression evidence classification

Executed locally against Z3 4.13.3.0 using its C API, with an exact expected-output comparison: seven UNSAT obligations and four SAT controls. SHA-256 ebeb30fece7cf0bd749a5fd90f93c52b569661831e69bd54b3917c49b77a8d64. Git blob 7ffcfb5e529e0c79ba7fb8996e9c2a0ba429492f.

The model partitions comparable executed baseline/candidate test outcomes into inherited failure, regression, improvement and retained pass. Classification is forbidden without matching test inventory, matching configuration and exact receipts, or for unexecuted/invalid results. The term inherited means only a failure in the same comparison unit on both trees, not identical root cause. Inventory identity, environment identity and receipt authenticity are abstract inputs and must be independently established. Aggregate suite outcomes cannot establish individual assertion correspondence. No production qualification cells change.
