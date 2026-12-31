# Trap optional success v7 candidate

Spec: https://github.com/atto-lang/atto-spec/pull/468. Tracking: https://github.com/atto-lang/atto-compilers-parity-testing/issues/79.

This suite supplements v1-v6 without rewriting their bytes or treating historical successful absence as a v7 pass. Default trap! and bare trap normalize one optional success layer. trap!? preserves it. Both retain returned Err and ordinary throw, and never catch panic. Parentheses distinguish postfix ? from the contiguous preserve suffix.

Seven expected-success fixtures, two terminal panic fixtures, five compile-negative fixtures. The stdout counter detects omitted/repeated operand evaluations, independently of exit 42. The negative syntax category must identify the separator/suffix error; a blanket unsupported trap diagnostic cannot pass. Type negatives require semantic mismatch with no guest artifact. Panic cases require actual guest execution and terminal panic, not a compile failure or ordinary Err.

This is AUTHORED_NOT_EXECUTED. The source integrity gate pins file bytes and expectations, not compiler behavior. Still needed: nominal NoneError vs OptionUnwrapError identity, original Err identity, typed error joins, alias/generic/ownership, cleanup, raise/cancellation, async and formatter round-trip. No target support inferred from the manifest; record exact compiler head/tree, source blob, guest artifact digest, target/toolchain, actual observed output, and nonzero executed CI steps per case. Unsupported profiles must remain explicitly unsupported.
