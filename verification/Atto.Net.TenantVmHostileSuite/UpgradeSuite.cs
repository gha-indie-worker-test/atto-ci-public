// Hot upgrade of a running tenant, from .NET. The guests are versions of shop.atto of tests/tenant-vm/lowered/typed in
// atto-source.llvm. What the core does in every case is tested there.
using System.Text.Json;
using Atto.Net.Tenancy;

internal static class UpgradeSuite
{
    private const int Cart = 0;
    private static readonly TimeSpan Patience = TimeSpan.FromSeconds(20);

    private static (TenantGuest Guest, ActorTypes Types) Load(TenantVMHost host, string guests, string name)
    {
        string folder = Path.Combine(guests, name);
        using JsonDocument manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(folder, "manifest.json")));
        string library = manifest.RootElement.GetProperty("library").GetString()!, digest = manifest.RootElement.GetProperty("sha256").GetString()!;
        return (host.LoadGuest(Path.Combine(folder, library), digest, GuestTrust.Reviewed),
            host.ReadActorTypes(File.ReadAllText(Path.Combine(folder, "actors.json")), digest));
    }

    private static void Same<T>(T got, T want)
    {
        if (!EqualityComparer<T>.Default.Equals(got, want)) throw new InvalidOperationException($"got {got}, want {want}");
    }

    private static void Refused(TenantVM vm, TenantGuest next, TenantVMStatus status, int? kind)
    {
        try { vm.Upgrade(next, Patience); }
        catch (TenantVMException refused)
        {
            Same((refused.Status, refused.Kind), (status, kind));
            return;
        }
        throw new InvalidOperationException($"the upgrade was allowed, want {status}");
    }

    public static int Run(string corePath, string guests)
    {
        using var host = new TenantVMHost(corePath, 4, 8);
        (TenantGuest shop, ActorTypes types) = Load(host, guests, "atto_typed_shop");
        TenantGuest next = Load(host, guests, "atto_typed_shop_next").Guest;
        TenantGuest otherState = Load(host, guests, "atto_typed_shop_state").Guest;
        (TenantGuest otherMessage, ActorTypes otherTypes) = Load(host, guests, "atto_typed_shop_message");

        byte[] Add(string item, int count) => types.Message(Cart, $$"""{"item": "{{item}}", "count": {{count}}}""");
        string Ask(TenantActor cart, string item, int count)
        {
            TenantTurn turn = cart.CallAsync(Add(item, count)).GetAwaiter().GetResult();
            return turn.Status == TenantVMStatus.Ok ? types.Reply(Cart, turn.Reply) : turn.Status.ToString();
        }
        (TenantVM, TenantActor) Open(string name)
        {
            TenantVM opened = host.Open(name, shop, TimeSpan.FromSeconds(5));
            TenantActor cart = opened.Spawn(Cart);
            Same(cart.Call(types.Arguments(Cart, "[100]"), [], out _), TenantVMStatus.Ok);
            return (opened, cart);
        }
        (TenantVM vm, TenantActor cart) = Open("shop");
        (TenantVM neighbour, TenantActor otherCart) = Open("neighbour");
        Same(Ask(cart, "tea", 2), """{"kinds":2,"count":102,"last":"tea"}""");

        Refused(vm, otherState, TenantVMStatus.StateChanged, Cart);
        Same(Ask(cart, "", 0), """{"kinds":3,"count":102,"last":"tea"}""");

        Same(vm.Upgrade(next, Patience), new TenantUpgrade(2, 1, 0));
        next.Dispose(); // the tenant keeps what it runs
        Same(Ask(cart, "jam", 1), """{"kinds":4,"count":1103,"last":"teajam"}""");
        Same(Ask(cart, "no", -1), "ActorRestarted");
        Same(Ask(cart, "", 0), """{"kinds":5,"count":2103,"last":"teajam"}""");

        // Back, with messages on their way.
        Task<TenantTurn>[] sent = [.. Enumerable.Range(0, 50).Select(_ => cart.CallAsync(Add("", 1)))];
        Same(vm.Upgrade(shop, Patience), new TenantUpgrade(3, 1, 0));
        foreach (TenantTurn turn in Task.WhenAll(sent).GetAwaiter().GetResult()) Same(turn.Status, TenantVMStatus.Ok);
        string end = Ask(cart, "", 0);
        Same(end.StartsWith("""{"kinds":56,""", StringComparison.Ordinal) ? "" : end, "");

        // A version with another Add. The old code finishes the old ones, and then only new ones are taken.
        sent = [.. Enumerable.Range(0, 50).Select(_ => cart.CallAsync(Add("", 1)))];
        Same(vm.Upgrade(otherMessage, Patience), new TenantUpgrade(4, 1, 0));
        foreach (TenantTurn turn in Task.WhenAll(sent).GetAwaiter().GetResult()) Same(turn.Status, TenantVMStatus.Ok);
        Same(Ask(cart, "", 0), "InterfaceChanged");
        byte[] gift = otherTypes.Message(Cart, """{"gift": true, "item": "", "count": 0}""");
        end = otherTypes.Reply(Cart, cart.CallAsync(gift).GetAwaiter().GetResult().Reply);
        Same(end.StartsWith("""{"kinds":107,""", StringComparison.Ordinal) ? "" : end, "");

        // Another tenant still has the code it was opened with.
        Same(Ask(otherCart, "tea", 2), """{"kinds":2,"count":102,"last":"tea"}""");
        GC.KeepAlive(neighbour);

        vm.Kill();
        vm.WaitClosed();
        try { vm.Upgrade(shop, Patience); }
        catch (TenantVMException gone) when (gone.Kind is null)
        {
            Console.WriteLine("UPGRADE_SUITE_PASS");
            return 0;
        }
        throw new InvalidOperationException("a tenant that has ended was upgraded");
    }
}
