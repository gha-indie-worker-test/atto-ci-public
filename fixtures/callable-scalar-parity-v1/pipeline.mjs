const declarations=`
fnc sub(int a,int b): int { return a-b; }
fnc twice(int x): int { return x*2; }
fnc nine(): int { return 9; }
`;
export const pipeline=[
  ['sub::do 26, 5 |> twice',42n],
  ['sub::call 26, 3 + 2 |> twice',42n],
  ['sub.! 26, 5 |> twice |> twice',84n],
  ['sub::call 26, (5 |> twice)',16n],
  ['sub::do 26, (5 |> twice) |> twice',32n],
  ['sub::do 26, 5 |> sub(4)',17n],
  ['nine::call! |> twice',18n],
  ['nine::do! |> twice',18n],
  ['sub(26,5) |> twice',42n],
  ['sub::do 26, 5 |> sub',null],
  ['sub::call 26, 5 |> twice, 3',null],
  ['nine::call |> twice',null]
].map(([expr,value])=>({
  id:expr,
  source:declarations+'pub fnc main(): int { return '+expr+'; }',
  value
}));
