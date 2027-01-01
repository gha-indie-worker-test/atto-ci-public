using Ores.Net.Runtime;

internal static class CountedSelectI64CursorSelfTest
{
    private static void Require(bool condition, string reason)
    {
        if (!condition) throw new Exception("counted select: " + reason);
    }
    private static void Round(CountedSelectI64Cursor cursor)
    { cursor.BeginRound(); Require(cursor.Pump(), "ready round commits"); }
    public static void Run()
    {
        Aggregate();
        ProjectedAggregate();
        LateProjectionFailure();
        var a = new SelectableI64Channel(2);
        var b = new SelectableI64Channel(2);
        a.TryWrite(10); a.TryWrite(30); b.TryWrite(20); b.TryWrite(40);
        var c = new CountedSelectI64Cursor(3, new object[] { a,b });
        Round(c); Round(c); Round(c);
        Require(c.Result().SequenceEqual(new long[]{10,20,30}), "fair exact three");
        Require(b.TryRead(out var fourth) && fourth == 40, "fourth not consumed");
        Require(a.PendingReaders+b.PendingReaders == 0 && !c.Cancel(), "terminal no waiter");

        var f = new SelectableI64Future();
        var g = new SelectableI64Future(); f.Resolve(21);
        c = new(2, new object[]{ f,f,g });
        Round(c); c.BeginRound();
        Require(!c.Pump() && g.PendingWaiters==1 && !c.Dirty,"pending Future");
        var producer = new Thread(() => g.Resolve(42)); producer.Start(); producer.Join();
        Require(c.Dirty && c.Pump() && c.Result().SequenceEqual(new long[]{21,42}),"identity retirement and cross-thread notification");
        Require(f.PendingWaiters+g.PendingWaiters==0,"no Future waiter leak");

        a = new(1); b = new(1); a.TryWrite(1); a.Close(); b.TryWrite(2);
        c = new(2,new object[]{a,a,b},false);
        Round(c); Round(c); Round(c);
        Require(c.Result().SequenceEqual(new long[]{1,2}),"EOF retires aliases, drains buffered data first");

        f = new(); c = new(1,new object[]{f}); c.BeginRound();
        Require(c.Cancel() && f.PendingWaiters==0 && f.Status==SelectableI64Future.FutureStatus.Pending,"cancel detaches without cancelling producer");
        Require(f.Resolve(42),"producer survives cancel");

        f = new(); f.Resolve(1); c = new(2,new object[]{f,f}); Round(c);
        Require(c.State==CountedSelectI64Cursor.CursorState.Failed && c.Failure?.Message=="SelectExhausted","no short batch");
        try { c.Result(); throw new Exception("partial result"); } catch(InvalidOperationException) {}
        Require(new CountedSelectI64Cursor(0,Array.Empty<object>()).Result().Length==0,"zero");
        a = new(1,1); c = new(2,new object[]{a,a});
        try { c.BeginRound(); throw new Exception("expected waiter quota failure"); } catch(InvalidOperationException) {}
        Require(a.PendingReaders==0 && c.State==CountedSelectI64Cursor.CursorState.Failed,"registration rollback");

        var foreign = false; c = new(1,new object[]{a});
        var t = new Thread(()=>{try{c.BeginRound();}catch(InvalidOperationException){foreign=true;}});
        t.Start(); t.Join();
        Require(foreign && a.PendingReaders==0,"foreign owner rejected");
        Require(c.Cancel(),"cancel ready");

        // Same mixed lexical-order cases as the Java counted runtime gate.
        a = new(2); a.TryWrite(20); a.TryWrite(30);
        f = new(); f.Resolve(10);
        c = new(2, new object[]{f,a}, false);
        Round(c); Round(c);
        Require(c.Result().SequenceEqual(new long[]{10,20}), "mixed lexical priority");
        Require(a.TryRead(out var remaining) && remaining == 30, "priority preserves unselected payload");

        a = new(2); b = new(2);
        a.TryWrite(10); a.TryWrite(40); b.TryWrite(30); b.TryWrite(50);
        f = new(); f.Resolve(20);
        c = new(4, new object[]{a,f,b,f});
        Round(c); Round(c); Round(c); Round(c);
        Require(c.Result().SequenceEqual(new long[]{10,20,30,40}), "mixed FAIR order and Future alias retirement");
        Require(b.TryRead(out remaining) && remaining == 50 && f.PendingWaiters == 0, "no extra commit or Future waiter");
        Require(a.PendingReaders + b.PendingReaders == 0, "no channel waiter");

        try { _ = new CountedSelectI64Cursor(1, new object[]{a,new object()}); throw new Exception("unsupported source accepted"); }
        catch (ArgumentException) {}
        Require(a.PendingReaders == 0, "unsupported source rejected before registration");
        Require(new CountedSelectI64Cursor(0, null!).Result().Length == 0, "zero ignores source list");

        a = new(1); b = new(2); var d = new SelectableI64Channel(1); f = new(); f.Resolve(99);
        c = new(3,new object[]{a,b,f,b,d}); Round(c);
        a.TryWrite(1); b.TryWrite(2); b.TryWrite(3); d.TryWrite(4);
        Round(c); Round(c);
        Require(c.Result().SequenceEqual(new long[]{99,2,4}),"exact surviving lexical alias fairness");
    }
    private static void Aggregate()
    {
        var a = new SelectableI64Channel(4);
        a.TryWrite(10); a.TryWrite(20); a.TryWrite(30); a.TryWrite(40);
        var batch = new CountedSelectI64Batch(3,new object[]{a});
        for (int i = 0; i < 3; i++)
        {
            Require(batch.Pump() && !batch.Completion.IsCompleted,"aggregate registration not settlement");
            Require(batch.Pump() && batch.Completion.IsCompleted == (i == 2),"aggregate exact retirement");
        }
        var result = batch.Completion.GetAwaiter().GetResult();
        Require(result.SequenceEqual(new long[]{10,20,30}),"aggregate exact immutable result");
        try { ((IList<long>)result)[0]=99; throw new Exception("mutable aggregate"); }
        catch (NotSupportedException) {}
        Require(a.TryRead(out var fourth) && fourth==40 && !batch.Cancel() && !batch.Pump(),"terminal no extra commit");
        var f = new SelectableI64Future();
        batch = new(2,new object[]{f});
        Require(batch.Pump() && !batch.Pump() && f.PendingWaiters==1,"pending aggregate");
        Require(batch.Cancel() && batch.Completion.IsCanceled && f.PendingWaiters==0,"cancel settles after cleanup");
        Require(f.Resolve(42),"cancel preserves independent producer");
        batch = new(2,new object[]{f,f});
        Require(batch.Pump() && batch.Pump() && batch.Completion.IsFaulted,"aggregate exhaustion");
        Require(batch.Completion.Exception?.InnerException is SelectExhaustedException,"typed exhaustion");
        var failedProducer = new SelectableI64Future();
        var producerError = new InvalidOperationException("SelectExhausted");
        batch = new(1,new object[]{failedProducer});
        Require(batch.Pump() && !batch.Pump(),"producer failure pending");
        failedProducer.Fail(producerError);
        Require(batch.Pump() && ReferenceEquals(batch.Completion.Exception?.InnerException,producerError)
                && failedProducer.PendingWaiters==0,"producer failure is not exhaustion");
        Require(new CountedSelectI64Batch(0,null!).Completion.Result.Count==0,"zero aggregate");
        batch = new(1,new object[]{a});
        var rejected = false;
        var foreign = new Thread(()=>{try{batch.Cancel();}catch(InvalidOperationException){rejected=true;}});
        foreign.Start();foreign.Join();
        Require(rejected && !batch.Completion.IsCompleted && batch.Cancel(),"foreign cancellation rejected");
    }

    private static void LateProjectionFailure()
    {
        for(int r=0;r<128;r++)
        {
            var a=new SelectableI64Channel(3); var b=new SelectableI64Channel(2);
            var f=new SelectableI64Future(); var pending=new SelectableI64Future();
            Require(a.TryWrite(7)&&a.TryWrite(9)&&b.TryWrite(33)&&f.Resolve(long.MinValue),"seed late failure");
            int first=0,failed=0,losers=0;
            var error=new OverflowException("checked negation overflow");
            Func<long,long> loser=v=>{losers++;return v;};
            var batch=new CountedSelectI64Batch(3,new object[]{a,f,b,f,pending},true,
                new Func<long,long>[] {v=>{first++;return v;},v=>{
                    failed++;Require(v==long.MinValue,"exact failing payload");
                    Require(a.PendingReaders+b.PendingReaders+f.PendingWaiters+pending.PendingWaiters==0,"retired before projection");
                    throw error;
                },loser,loser,loser});
            Require(batch.Pump()&&batch.Pump()&&!batch.Completion.IsCompleted,"prefix not published");
            Require(batch.Pump()&&batch.Pump(),"late failure progress");
            Require(ReferenceEquals(batch.Completion.Exception?.InnerException,error),"exact late failure");
            Require(first==1&&failed==1&&losers==0&&!batch.Pump()&&!batch.Cancel(),"terminal once");
            Require(a.PendingReaders+b.PendingReaders+f.PendingWaiters+pending.PendingWaiters==0,"no late waiter");
            Require(pending.Status==SelectableI64Future.FutureStatus.Pending&&pending.Resolve(42),"losing producer survives");
            var next=new CountedSelectI64Batch(3,new object[]{a,b,pending});
            for(int i=0;i<6;i++)Require(next.Pump(),"reuse progress");
            Require(next.Completion.Result.SequenceEqual(new long[]{9,33,42}),"preserved peer payloads");
        }
        Console.WriteLine("LATE_PROJECTION_FAILURE_PASS rounds=128");
    }

    private static void ProjectedAggregate()
    {
        var a = new SelectableI64Channel(2);
        var b = new SelectableI64Channel(1);
        var f = new SelectableI64Future();
        a.TryWrite(1); a.TryWrite(4); b.TryWrite(3); f.Resolve(2);
        var batch = new CountedSelectI64Batch(4, new object[]{a,f,b,a,f}, true,
            new Func<long,long>[] {v=>v+10,v=>v+20,v=>v+30,v=>v+40,
                _=>throw new Exception("retired alias projected")});
        for (int i=0;i<8;i++) Require(batch.Pump(), "mixed projection progress");
        Require(batch.Completion.Result.SequenceEqual(new long[]{11,22,33,44}), "mixed lexical projections");
        Require(a.PendingReaders+b.PendingReaders+f.PendingWaiters==0, "no mixed projection waiter leak");
        try { _ = new CountedSelectI64Batch(1,new object[]{a},true,Array.Empty<Func<long,long>>()); throw new Exception("mismatch accepted"); }
        catch (ArgumentException) {}
        try { _ = new CountedSelectI64Batch(1,new object[]{a},true,new Func<long,long>[] {null!}); throw new Exception("null projector accepted"); }
        catch (ArgumentException) {}
        Require(a.PendingReaders==0,"invalid plan rejected before registration");
        Require(new CountedSelectI64Batch(0,null!,true,new Func<long,long>[] {null!}).Completion.Result.Count==0,"zero ignores plan");
        a.TryWrite(10); a.TryWrite(20);
        var error = new InvalidOperationException("projection failed");
        batch = new CountedSelectI64Batch(2,new object[]{a},true,new Func<long,long>[] {_=>throw error});
        Require(batch.Pump() && batch.Pump() && ReferenceEquals(batch.Completion.Exception?.InnerException,error),"projection failure identity");
        Require(a.PendingReaders==0 && a.TryRead(out var remaining) && remaining==20 && !batch.Pump(),"no next commit after projection failure");
    }

}
