"""CBC transfer model gate; proof claims are arithmetic-model-only."""
import pathlib
import subprocess

EXPECTED = (
    ('pre_feasible', 'sat'),
    ('exact_post_violation', 'unsat'),
    ('conservation_violation', 'unsat'),
    ('missing_credit_bound', 'sat'),
    ('missing_debit_bound', 'sat'),
    ('credit_omission_mutant', 'sat'),
    ('conservation_only_weakness', 'sat'),
    ('zero_transfer_identity_violation', 'unsat'),
)


def validate(output):
    if output.splitlines() != [line for pair in EXPECTED for line in pair]:
        raise ValueError('unexpected or incomplete solver transcript')


def bounded_reference():
    # Independent signed 8-bit integer oracle, without modular arithmetic.
    admitted = 0
    for b in range(128):
        for t in range(128):
            for a in range(128):
                if a > b or a > 127 - t:
                    continue
                f, g = b - a, t + a
                if not (0 <= f <= 127 and 0 <= g <= 127 and f + g == b + t):
                    raise RuntimeError('bounded reference violation')
                admitted += 1
    if admitted != 707264:
        raise RuntimeError(f'unexpected admitted census: {admitted}')
    return admitted


def main():
    expected = [line for pair in EXPECTED for line in pair]
    validate('\n'.join(expected))
    for bad in (expected[:-1], expected[2:] + expected[:2], expected[:1] + ['unknown'] + expected[2:]):
        try:
            validate('\n'.join(bad))
        except ValueError:
            continue
        raise RuntimeError('transcript negative control accepted')
    model = pathlib.Path(__file__).resolve().parents[1] / 'formal/cbc-transfer-conservation-v1.smt2'
    result = subprocess.run(['z3', '-smt2', str(model)], capture_output=True, text=True, timeout=60, check=True)
    if result.stderr.strip():
        raise RuntimeError(result.stderr)
    validate(result.stdout)
    print(f'CBC_TRANSFER_MODEL_ONLY obligations=8 transcript_controls=3 i8_admitted={bounded_reference()}')


if __name__ == '__main__':
    main()
