import test from "node:test";
import assert from "node:assert/strict";
import {normalizeSchedule as n, admitSchedule as a} from "../scripts/scheduler-config-policy-v1.mjs";
const valid = [
  [[], {}],
  [[["scheduler-mode","3"]], {mode:"work-stealing"}],
  [[["scheduler-mode","work-stealing"]], {mode:"work-stealing"}],
  [[["scheduler-mode","0"]], {mode:"auto"}],
  [[["scheduler-mode","1"]], {mode:"fifo"}],
  [[["scheduler-mode","2"]], {mode:"round-robin"}],
  [[["scheduler-mode","11"],["scheduler-seed","0"],["scheduler-threads","1"],["clock-mode","virtual"]], {mode:"deterministic",seed:0,"scheduler-threads":1,clock:"virtual"}],
  [[["scheduler-mode","edf"],["clock-mode","wall-clock"],["deadline-miss","panic"]], {mode:"edf",clock:"wall-clock",deadlineMiss:"panic"}],
  [[["clock-mode","accelerated"],["time-scale","6/4"]], {clock:"accelerated",scale:{numerator:"3",denominator:"2"}}],
  [[["clock-mode","accelerated"],["time-scale","10"]], {clock:"accelerated",scale:{numerator:"10",denominator:"1"}}],
  [[["scheduler-backlog","catch-up"],["scheduler-max-catch-up","1024"]], {backlog:"catch-up",maxCatchUp:1024}],
];
for (const [i,[input,expected]] of valid.entries()) test("valid request "+i,()=>assert.deepEqual(n(input),expected));
const invalid = [
  [["scheduler-mode","4"]], [["scheduler-mode","03"]], [["scheduler-mode","EDF"]],
  [["scheduler-mode","3"],["scheduler-mode","work-stealing"]],
  [["scheduler-threads","0"]], [["scheduler-threads","4294967296"]],
  [["scheduler-threads","+1"]], [["scheduler-threads"," 1"]], [["scheduler-threads","1\n"]],
  [["scheduler-quantum","-1"]], [["scheduler-queue-bound","1e3"]],
  [["clock-mode","accelerated"]], [["time-scale","2"]],
  [["clock-mode","accelerated"],["time-scale","0/1"]],
  [["clock-mode","accelerated"],["time-scale","1/0"]],
  [["clock-mode","accelerated"],["time-scale","1/2/3"]],
  [["clock-mode","accelerated"],["time-scale","9223372036854775808"]],
  [["scheduler-mode","deterministic"],["scheduler-threads","2"]],
  [["scheduler-mode","deterministic"],["clock-mode","wall-clock"]],
  [["scheduler-seed","1"]], [["scheduler-mode","11"],["scheduler-seed","4294967296"]],
  [["deadline-miss","skip"]], [["scheduler-backlog","catch-up"]],
  [["scheduler-backlog","skip"],["scheduler-max-catch-up","1"]],
  [["scheduler-backlog","catch-up"],["scheduler-max-catch-up","1025"]],
  [["allow-all","true"]], [["__proto__","x"]], [["scheduler-mode",3]],
];
for (const [i,input] of invalid.entries()) test("invalid request "+i,()=>assert.throws(()=>n(input),RangeError));
const cap = {modes:["auto","work-stealing"],clocks:["wall-clock"],options:["scheduler-mode","scheduler-threads","clock-mode"],ceilings:{"scheduler-threads":4}};
test("no options retains legacy path",()=>assert.deepEqual(a([],null),{}));
test("missing capabilities fail closed",()=>assert.throws(()=>a([["scheduler-mode","3"]],null),RangeError));
test("unsupported mode fails closed",()=>assert.throws(()=>a([["scheduler-mode","edf"]],cap),RangeError));
test("unsupported clock fails closed",()=>assert.throws(()=>a([["clock-mode","virtual"]],cap),RangeError));
test("unsupported tuning fails closed",()=>assert.throws(()=>a([["scheduler-quantum","1"]],cap),RangeError));
test("ceiling is enforced",()=>assert.throws(()=>a([["scheduler-threads","5"]],cap),RangeError));
test("missing ceiling is not unlimited",()=>assert.throws(()=>a([["scheduler-threads","1"]],{...cap,ceilings:{}}),RangeError));
test("admitted request preserves normalized mode",()=>assert.deepEqual(a([["scheduler-mode","3"],["scheduler-threads","4"]],cap),{mode:"work-stealing","scheduler-threads":4}));

test("deterministic alias supplies safe required defaults",()=>assert.deepEqual(n([["scheduler-mode","11"]]),{mode:"deterministic","scheduler-threads":1,clock:"virtual"}));
const deterministic = {modes:["deterministic"],clocks:["virtual"],options:["scheduler-mode","scheduler-threads","clock-mode"],ceilings:{"scheduler-threads":1}};
test("derived defaults require capability admission",()=>assert.deepEqual(a([["scheduler-mode","11"]],deterministic),{mode:"deterministic","scheduler-threads":1,clock:"virtual"}));
test("derived virtual clock cannot be ignored",()=>assert.throws(()=>a([["scheduler-mode","11"]],{...deterministic,clocks:[]}),RangeError));
test("derived carrier limit cannot be ignored",()=>assert.throws(()=>a([["scheduler-mode","11"]],{...deterministic,options:["scheduler-mode","clock-mode"]}),RangeError));
test("derived carrier ceiling cannot be ignored",()=>assert.throws(()=>a([["scheduler-mode","11"]],{...deterministic,ceilings:{}}),RangeError));
test("rational scale is immutable",()=>assert.throws(()=>{n([["clock-mode","accelerated"],["time-scale","1/2"]]).scale.numerator="2"},TypeError));
