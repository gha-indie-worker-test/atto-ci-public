import { startup } from './frontend.mjs';

// Static C# for the existing ActorRuntime. A private bootstrap turn installs
// the scalar state before this driver exposes the worker for DATA delivery.
export function emit(p) {
  const lines = [
    'using System;',
    'using System.Threading.Tasks;',
    'using System.Buffers.Binary;',
    'using Ores.Net.Runtime;',
    'using var runtime = new ActorRuntime(new ActorRuntimeOptions { MaxActors=32, ActorPersistentBytes=256, ActorScratchBytes=64, ActorStackBytes=16, NativeBudgetBytes=131072 });',
    'var deadline = TimeSpan.FromSeconds(10);',
    'var replies=new System.Collections.Concurrent.ConcurrentDictionary<ActorRef,TaskCompletionSource<long>>();',
    'ActorRef Spawn(long[] snapshot) {',
    '  long[]? init=(long[])snapshot.Clone();',
    '  ActorNativeScalarState? state=null;',
    '  var ready=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);',
    '  var actor=runtime.Spawn(ActorKind.' + (p.isolated ? 'Private' : 'Shared') + ', (context,mail)=>{',
    '    if(state==null){',
    '      try{',
    '        var data=init!;',
    p.guard
      ? '        if(data[' +
        p.guard.slot +
        ']==' +
        p.guard.excluded +
        'L)throw new Exception("E_INIT_FAILURE");'
      : '',
    '        long initial=checked(' +
      startup(
        p,
        (i) => 'data[' + i + ']',
        (op, a, b) => a + op + b,
      ) +
      ');',
    '        state=new ActorNativeScalarState(new long[]{initial},new byte[]{1});',
    '        state.AddInt64(context,0,0); Array.Clear(data); init=null; ready.SetResult(true); return;',
    '      } catch(Exception ex){if(init!=null)Array.Clear(init);init=null;ready.SetException(ex);throw;}',
    '    }',
    '    try{',
    p.counter
      ? '      long delta=BinaryPrimitives.ReadInt64LittleEndian(mail.Span); if(delta==0)throw new DivideByZeroException();'
      : '      const long delta=0;',
    '      replies[context.Self].SetResult(state.AddInt64(context,0,delta));',
    '    }catch(Exception ex){replies[context.Self].SetException(ex);throw;}',
    '  });',
    '  runtime.Send(actor,ReadOnlySpan<byte>.Empty);',
    '  ready.Task.WaitAsync(deadline).GetAwaiter().GetResult();return actor;',
    '}',
    'Task<long> Send(ActorRef dest,long delta){',
    '  var reply=new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);',
    '  replies[dest]=reply;Span<byte> b=stackalloc byte[8];BinaryPrimitives.WriteInt64LittleEndian(b,delta);',
    '  runtime.Send(dest,b);return reply.Task.WaitAsync(deadline);',
    '}',
  ];
  for (const [i, { args }] of p.instances.entries()) {
    lines.push('var s' + i + '=new long[' + args.length + '];');
    for (const a of args) {
      const v = 's' + i + '[' + a.slot + ']';
      lines.push(v + '=' + a.value + 'L;');
      if (a.trace) lines.push('Console.Write(' + v + ');');
    }
    lines.push('var a' + i + '=Spawn(s' + i + ');');
    if (!p.counter) lines.push('Array.Clear(s' + i + ');');
  }
  if (p.counter)
    lines.push(
      'int restarts=0;try{while(Console.ReadLine() is string line){',
      ' try{Console.WriteLine(await Send(a0,long.Parse(line)));}',
      ' catch(DivideByZeroException){replies.TryRemove(a0,out _);if(restarts++==16)throw new InvalidOperationException("E_RESTART_LIMIT");a0=Spawn(s0);}',
      '}}finally{Array.Clear(s0);replies.Clear();}',
    );
  else {
    for (const i of p.instances.keys()) lines.push('var reply' + i + '=Send(a' + i + ',0);');
    for (const i of p.instances.keys())
      lines.push('var r' + i + '=await reply' + i + ';await runtime.DrainAndStop(a' + i + ');');
    for (const w of p.writes)
      lines.push('Console.Write(' + (typeof w === 'string' ? JSON.stringify(w) : 'r' + w) + ');');
  }
  return lines.join('\n');
}
