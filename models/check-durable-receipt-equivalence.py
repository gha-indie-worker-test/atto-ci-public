#!/usr/bin/env python3
"""Compare independent JS/C++ reachable labelled graphs, not just totals."""
from pathlib import Path
import subprocess
import tempfile
import json

MODEL = Path(__file__).with_name('virtual-actor-durable-receipts-v1.mjs')
MARKER = '  const baseline=explore("none");'
ADAPTER = r'''
  const key = s => [s.phase,s.g,+s.restored,s.rev,...s.work,...s.receipt].join(',');
  const queue=[initial], visited=new Set([key(initial)]);
  for (const s of queue) for (const a of actions) {
    const {t,out}=step(s,a,'none');
    const dest=key(t);
    console.log([key(s),a.kind,a.id??0,a.p??0,a.g??0,out,dest].join('|'));
    if (!visited.has(dest)) { visited.add(dest); queue.push(t); }
  }
  return {states:visited.size};
'''
CPP = r'''
#include <array>
#include <iostream>
#include <set>
#include <string>
#include <vector>
using State = std::array<int,8>;
enum { Phase, Gen, Restored, Revision, Work, Work1, Receipt, Receipt1 };
struct Action { std::string kind; int id=0, payload=0, gen=0; };
std::string key(const State& s) {
  std::string r;
  for (int v:s) { if (!r.empty()) r+=","; r+=std::to_string(v); }
  return r;
}
int main(int argc,char** argv) {
  const std::string mutant=argc==2?argv[1]:"none";
  std::vector<Action> actions;
  for(int id=0;id<2;++id) for(int p=1;p<=2;++p) {
    actions.push_back({"admit",id,p});
    for(int g=1;g<=3;++g) {
      actions.push_back({"commit",id,p,g});
      actions.push_back({"reply",id,p,g});
    }
  }
  for(auto kind:{"crash","retire","reserve","restore","publish","abort","inspect"}) actions.push_back({kind});
  const State initial{0,1,0,0,0,0,0,0};
  std::set<State> seen{initial};
  std::vector<State> queue{initial};
  for(size_t i=0;i<queue.size();++i) {
    const State s=queue[i];
    for(const Action& a:actions) {
      State t=s;
      std::string out="deny";
      const int w=Work+a.id, r=Receipt+a.id;
      if(a.kind=="inspect") out="inspect";
      else if(s[Phase]==0) {
        if(a.kind=="crash") { t[Phase]=1; t[Work]=t[Work1]=t[Restored]=0; out="fence"; }
        else if(a.kind=="admit") {
          if(s[r]!=0) { if(s[r]==a.payload || mutant=="wrong_payload") out="replay"; }
          else if(s[w]==0) { t[w]=a.payload; out="admit"; }
        } else if(a.gen==s[Gen] || mutant=="stale_generation") {
          if(a.kind=="commit" && s[w]==a.payload && s[r]==0) {
            t[r]=a.payload; t[w]=0; t[Revision]+=a.payload; out="commit";
          } else if(a.kind=="reply" && s[r]==a.payload) out="reply";
        }
      } else if(s[Phase]==1 && a.kind=="retire") { t[Phase]=2; out="retire"; }
      else if(s[Phase]==2 && a.kind=="reserve" && s[Gen]<3) { t[Phase]=3; ++t[Gen]; out="reserve"; }
      else if(s[Phase]==3) {
        if(a.kind=="restore") { t[Restored]=1; out="restore"; }
        else if(a.kind=="publish" && (s[Restored] || mutant=="skip_restore")) { t[Phase]=0; out="publish"; }
        else if(a.kind=="abort") { t[Phase]=2; t[Restored]=0; out="abort"; }
      }
      std::cout<<key(s)<<'|'<<a.kind<<'|'<<a.id<<'|'<<a.payload<<'|'<<a.gen<<'|'<<out<<'|'<<key(t)<<'\n';
      if(seen.insert(t).second) queue.push_back(t);
    }
  }
}
'''


def run(*args):
    return subprocess.check_output(args, text=True, timeout=60)


def graph(output):
    rows = output.splitlines()
    edges = {}
    for row in rows:
        fields = row.split('|')
        if len(fields) != 7:
            raise ValueError(f'invalid transition: {row}')
        key = tuple(fields[:5])
        if key in edges:
            raise ValueError(f'duplicate transition: {key}')
        edges[key] = tuple(fields[5:])
    if not edges:
        raise ValueError('empty graph')
    return edges


def main():
    baseline = json.loads(run('node', str(MODEL)))['baseline']
    source = MODEL.read_text()
    if source.count(MARKER) != 1:
        raise ValueError('reference adapter anchor changed; inspect model')
    # Preserve the reference transition function verbatim, replace exploration only.
    prefix = source.split(MARKER)[0]
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        js = root / 'edges.mjs'
        js.write_text(prefix + ADAPTER + '\n}\nverifyVirtualReceipts();\n')
        cpp = root / 'edges.cpp'
        cpp.write_text(CPP)
        exe = root / 'edges'
        run('g++', '-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror', str(cpp), '-o', str(exe))
        expected = graph(run('node', str(js)))
        actual = graph(run(str(exe)))
        states = {k[0] for k in expected}
        if len(states) != baseline['states'] or len(expected) != baseline['edges']:
            raise AssertionError('incomplete reference exploration')
        if expected != actual:
            diff = sorted(k for k in expected.keys() | actual.keys() if expected.get(k) != actual.get(k))
            k = diff[0]
            raise AssertionError(f'{len(diff)} mismatches; first {k}: JS={expected.get(k)} C++={actual.get(k)}')
        controls = {}
        for mutant in ('wrong_payload', 'stale_generation', 'skip_restore'):
            changed = graph(run(str(exe), mutant))
            common = expected.keys() & changed.keys()
            count = sum(expected[k] != changed[k] for k in common)
            if count == 0:
                raise AssertionError(f'undetected mutation: {mutant}')
            controls[mutant] = count
        print(json.dumps({'states': len(states), 'transitions': len(expected), 'mismatches': 0,
                          'negative_control_mismatches_on_common_edges': controls}, indent=2))


if __name__ == '__main__':
    main()
