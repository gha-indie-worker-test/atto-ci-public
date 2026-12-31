// Independent fixed-schema address proof; not compiler, allocator or lifetime verification.
const widths = Array.from({length: 11}, (_, i) => 2 ** i);
const layouts = [['aos', 1], ['soa', 1], ...widths.map(w => ['aosoa', w])];
const lines = ['(set-logic QF_LIA)', '(set-option :timeout 30000)',
    ...['n','i','j','f','g','base','blocks','bi','bj','li','lj'].map(x => `(declare-const ${x} Int)`),
    '(define-fun cap () Int 4294967295)',
    '(define-fun size ((k Int)) Int (ite (= k 0) 8 (ite (= k 1) 4 1)))',
    '(define-fun field ((k Int)) Bool (and (<= 0 k) (< k 3)))',
    '(define-fun live ((k Int)) Bool (and (<= 0 k) (< k n)))'];
const check = (...claims) => lines.push('(push)', ...claims.map(c => `(assert ${c})`), '(check-sat)', '(pop)');
for (const [kind, w] of layouts) {
    const tag = kind + w, stride = Math.ceil(13*w/8)*8;
    const extent = kind === 'aos' ? '(* 16 n)' : kind === 'soa' ? '(* 13 n)' : `(* ${stride} blocks)`;
    const offset = kind === 'aos' ? '(+ (* 16 k) (ite (= h 0) 0 (ite (= h 1) 8 12)))' :
        kind === 'soa' ? '(ite (= h 0) (* 8 k) (ite (= h 1) (+ (* 8 n) (* 4 k)) (+ (* 12 n) k)))' :
        `(+ (* ${stride} b) (ite (= h 0) (* 8 l) (ite (= h 1) (+ ${8*w} (* 4 l)) (+ ${12*w} l))))`;
    const total = `extent_${tag}`, addr = `addr_${tag}`, ok = `ok_${tag}`, split = `split_${tag}`;
    // The ceiling relation is exact for nonnegative n; each cell has a unique Euclidean split.
    const ceiling = kind === 'aosoa' ? `(and (<= 0 blocks) (<= n (* ${w} blocks)) (< (- (* ${w} blocks) ${w}) n))` : 'true';
    const decomposition = kind === 'aosoa' ? `(and (<= 0 b) (<= 0 l) (< l ${w}) (= k (+ (* ${w} b) l)))` : 'true';
    lines.push(`(define-fun ${total} () Int ${extent})`,
        `(define-fun ${addr} ((k Int) (h Int) (b Int) (l Int)) Int (+ base ${offset}))`,
        `(define-fun ${ok} () Bool (and (<= 0 n) (<= 0 base) (<= (+ base ${total}) cap) ${ceiling}))`,
        `(define-fun ${split} ((k Int) (b Int) (l Int)) Bool ${decomposition})`);
    const x = `(${addr} i f bi li)`, y = `(${addr} j g bj lj)`;
    const cell = [ok, '(live i)', '(field f)', `(${split} i bi li)`];
    check(...cell, `(or (< ${x} base) (> (+ ${x} (size f)) (+ base ${total})))`);
    // All scalar offsets preserve their natural alignment relative to aligned base.
    check(...cell, `(or (and (= f 0) (distinct (mod (- ${x} base) 8) 0)) (and (= f 1) (distinct (mod (- ${x} base) 4) 0)))`);
    const overlap = [`(< ${x} (+ ${y} (size g)))`, `(< ${y} (+ ${x} (size f)))`];
    if (kind === 'aosoa') {
        const pair = [...cell, '(live j)', '(field g)', `(${split} j bj lj)`];
        // Prove intra-block containment before using it as a lemma for ordered blocks.
        const bound = (a, b, k) => `(and (<= (+ base (* ${stride} ${b})) ${a}) (<= (+ ${a} (size ${k})) (+ base (* ${stride} (+ ${b} 1)))))`;
        check(...cell, `(not ${bound(x,'bi','f')})`);
        check(...pair, '(distinct bi bj)', bound(x,'bi','f'), bound(y,'bj','g'), ...overlap);
        check(...pair, '(= bi bj)', '(distinct f g)', ...overlap);
        check(...pair, '(= bi bj)', '(= f g)', '(distinct i j)', ...overlap);
    } else {
        check(...cell, '(live j)', '(field g)', `(${split} j bj lj)`, '(or (distinct i j) (distinct f g))', ...overlap);
    }
    check(...cell, `(or (< ${x} 0) (> (+ ${x} (size f)) cap))`);
    check(...cell, '(= n 5)', '(= i 4)', '(= f 2)', '(= base 0)');
}
// Mutants: missing logical bound, dropped block identity, unchecked span.
check('(= n 5)', '(= i 5)', '(= base 0)', '(= blocks 1)', '(= bi 0)', '(= li 5)', '(= f 0)', '(>= i n)', '(<= (+ (addr_aosoa8 i f bi li) (size f)) extent_aosoa8)');
check('(= n 9)', '(= i 0)', '(= j 8)', '(live i)', '(live j)', '(split_aosoa8 i bi li)', '(split_aosoa8 j bj lj)', '(distinct i j)', '(= li lj)');
check('(= n 1)', '(= i 0)', '(= f 2)', '(= base (- cap 7))', '(> (+ (addr_aos1 i f bi li) (size f)) cap)');
process.stdout.write(lines.join('\n') + '\n');
