// atto deploy for tenants, from .NET. The guests are those of UpgradeSuite.cs. This suite is the process, its customers and the
// operator. What the core does in every case is tested in atto-source.llvm.
using System.Net.Sockets;
using System.Text.Json;
using Atto.Net.Tenancy;

internal static class DeploySuite
{
    private const int Cart = 0;

    private sealed record Program(string Library, string Digest, string Actors)
    {
        internal static Program Read(string guests, string name)
        {
            string folder = Path.Combine(guests, name);
            using JsonDocument manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(folder, "manifest.json")));
            return new(Path.Combine(folder, manifest.RootElement.GetProperty("library").GetString()!),
                manifest.RootElement.GetProperty("sha256").GetString()!, File.ReadAllText(Path.Combine(folder, "actors.json")));
        }
        internal TenantGuest Load(TenantVMHost host) => host.LoadGuest(Library, Digest, GuestTrust.Reviewed);
    }

    private static void Same<T>(T got, T want)
    {
        if (!EqualityComparer<T>.Default.Equals(got, want)) throw new InvalidOperationException($"got {got}, want {want}");
    }
    private static void Check(bool condition, string what)
    {
        if (!condition) throw new InvalidOperationException(what);
    }

    private sealed class Customer
    {
        private readonly TenantVM _vm;
        private readonly TenantActor _cart;
        private readonly ActorTypes _types;

        internal Customer(TenantVMHost host, TenantDeploy deploy, ActorTypes types, string name)
        {
            _types = types;
            _vm = deploy.Open("shop", name, host.DefaultLimits with { RestartBudget = 1000, RestartBackoffMs = 0 });
            _cart = _vm.Spawn(Cart);
            Same(_cart.Call(types.Arguments(Cart, "[100]"), [], out _), TenantVMStatus.Ok);
        }

        /// <summary>Null if its code failed. The newer version fails if the count is negative.</summary>
        internal long? Add(int count)
        {
            TenantTurn turn = _cart.CallAsync(_types.Message(Cart, $$"""{"item": "", "count": {{count}}}""")).GetAwaiter().GetResult();
            GC.KeepAlive(_vm);
            if (turn.Status == TenantVMStatus.ActorRestarted) return null;
            Same(turn.Status, TenantVMStatus.Ok);
            using JsonDocument reply = JsonDocument.Parse(_types.Reply(Cart, turn.Reply));
            return reply.RootElement.GetProperty("count").GetInt64();
        }

        /// <summary>The newer version adds 1000 each time.</summary>
        internal bool IsNewer()
        {
            long? before = Add(0), added = Add(0) - before;
            Check(added is 0 or 1000, $"added {added}");
            return added == 1000;
        }
    }

    /// <summary>The atto-deploy command, as far as this suite needs it.</summary>
    private sealed class Operator(string socket)
    {
        internal Dictionary<string, string> Ask(string request)
        {
            using var client = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
            client.Connect(new UnixDomainSocketEndPoint(socket));
            using var stream = new NetworkStream(client);
            stream.Write(System.Text.Encoding.UTF8.GetBytes($"atto-deploy-control/1\t{request}\n"));
            string[] lines = new StreamReader(stream).ReadToEnd().Split('\n');
            Check(lines is [.., "end", ""], "an incomplete answer");
            var fields = lines[1..^2].Select(line => line.Split('\t', 2)).ToDictionary(line => line[0], line => line[1]);
            fields["status"] = lines[0][(lines[0].LastIndexOf('\t') + 1)..];
            return fields;
        }
        internal Dictionary<string, string> Inspect() => Ask("inspect");
        internal Dictionary<string, string> Change(string verb, string rest = "")
        {
            string id = Ask("issue\tshop")["operation"].Replace(':', '\t');
            return Ask($"{verb}\tshop\t{id}\t{Inspect()["epoch"]}{rest}");
        }
        internal Dictionary<string, string> Stage(Program program) => Change("stage", $"\t{program.Digest}\t{program.Library}");
        internal Dictionary<string, string> Canary(Program program, Action meanwhile)
        {
            Same(Stage(program)["status"], "OK");
            Same(Change("canary-start", "\t2000,10000\t30,60000,0")["status"], "OK");
            for (;;)
            {
                Dictionary<string, string> now = Inspect();
                if (now["canary"] is not ("running" or "rolling-back")) return now;
                meanwhile();
            }
        }
    }

    private static string Refused(Action action)
    {
        try { action(); }
        catch (ValueRefusedException refused) { return refused.Message; }
        throw new InvalidOperationException("this was allowed");
    }

    /// <summary>A process that runs until <paramref name="work"/> ends. It starts on the older version, unless another was promoted.</summary>
    private static void Process(string core, string directory, Program shop, Action<TenantVMHost, TenantDeploy, ActorTypes, Operator> work)
    {
        string socket = Path.Combine(directory, "socket");
        Customer customer;
        using (var host = new TenantVMHost(core, 4, 100))
        using (var deploy = new TenantDeploy(host, new DeployOptions { Socket = socket, Store = Path.Combine(directory, "store"), Build = "one" }))
        {
            using (TenantGuest guest = shop.Load(host)) Same(deploy.Offer("shop", guest), null);
            ActorTypes types = host.ReadActorTypes(shop.Actors, shop.Digest);
            using var stop = new CancellationTokenSource();
            Task poller = Task.Factory.StartNew(() =>
            {
                while (!stop.IsCancellationRequested) Check(deploy.Poll(TimeSpan.FromMilliseconds(50)), "the socket failed");
            }, TaskCreationOptions.LongRunning);
            work(host, deploy, types, new Operator(socket));
            stop.Cancel();
            poller.GetAwaiter().GetResult();
            customer = new Customer(host, deploy, types, "last");
        }
        Check(!File.Exists(socket), "the socket is still there");
        Check(customer.Add(0) is not null, "the tenant did not go on without the endpoint");
    }

    public static int Run(string core, string guests)
    {
        Program shop = Program.Read(guests, "atto_typed_shop"), next = Program.Read(guests, "atto_typed_shop_next");
        Program otherState = Program.Read(guests, "atto_typed_shop_state");
        string directory = $"/tmp/atto-net-deploy-{Environment.ProcessId}"; // the path of a socket has to be short
        const UnixFileMode Private = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute;
        if (OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
        Directory.CreateDirectory(directory, Private);
        Directory.CreateDirectory(Path.Combine(directory, "store"), Private);

        Process(core, directory, shop, (host, deploy, types, atto) =>
        {
            Customer Open(int i) => new(host, deploy, types, $"customer-{i}");
            List<Customer> customers = [.. Enumerable.Range(0, 40).Select(Open)];
            int Newer() => customers.Count(customer => customer.IsNewer());

            string why = Refused(() => new TenantDeploy(host, new DeployOptions { Socket = Path.Combine(directory, "socket") }).Dispose());
            Check(why.Contains("another process", StringComparison.Ordinal), why);
            using (TenantGuest guest = shop.Load(host)) why = Refused(() => deploy.Offer("shop", guest));
            Check(why.Contains("its name is taken", StringComparison.Ordinal), why);
            try { deploy.Open("other", "x", host.DefaultLimits).Dispose(); Check(false, "nobody offers this"); }
            catch (TenantVMException refused) { Same(refused.Status, TenantVMStatus.InvalidArgument); }
            Dictionary<string, string> answer = atto.Stage(otherState);
            Same(answer["status"], "INCOMPATIBLE");
            Check(answer["reason"].Contains("keeps its state in another form", StringComparison.Ordinal), answer["reason"]);

            // By hand. Tenants that come later are treated like the others.
            Same(atto.Stage(next)["status"], "OK");
            Same(Newer(), 0);
            answer = atto.Change("traffic", "\t3000");
            int some = Newer();
            Check(some is > 2 and < 25, $"{some} tenants");
            Same(answer["on_candidate"], $"{some}");
            customers.AddRange(Enumerable.Range(40, 20).Select(Open));
            Same(atto.Inspect()["on_candidate"], $"{Newer()}");
            Same(atto.Change("traffic", "\t0")["status"], "OK");
            Same(Newer(), 0);
            Same(atto.Change("abort")["status"], "OK");

            // A canary that fails, and one that does not.
            void AddToAll(int count) { foreach (Customer customer in customers) customer.Add(count); }
            answer = atto.Canary(next, () => AddToAll(-1));
            Same((answer["canary"], answer["stable"]), ("rolled-back", "host"));
            Same(Newer(), 0);
            answer = atto.Canary(next, () => AddToAll(1));
            Same((answer["canary"], answer["stable"]), ("promoted", next.Digest));
            Same(Newer(), customers.Count);
        });
        Process(core, directory, shop, (host, deploy, types, atto) =>
        {
            Check(new Customer(host, deploy, types, "customer-1").IsNewer(), "the promoted version was forgotten");
            Same(atto.Inspect()["unconfirmed_starts"], "1");
            Check(deploy.Started(), "the start was not written down");
            Check(!atto.Inspect().ContainsKey("unconfirmed_starts"), "the start was not confirmed");
        });
        Directory.Delete(directory, recursive: true);
        Console.WriteLine("DEPLOY_SUITE_PASS");
        return 0;
    }
}
