using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Compiler;

// `option.map(f)` and the other members of Option and Result whose bodies are shared
// Atto functions: `value.member(args)` is `member(value, args)` of alloc/option_with or
// alloc/result_with. contracts/virtual-members-v1 in atto-common-source lists them.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string SharedPrefix = "@atto.alloc/";

        private static readonly HashSet<string> SharedMembers = new(StringComparer.Ordinal)
        {
            "map", "map_err", "and_then", "or_else", "unwrap_or", "unwrap_or_else", "ok", "ok_or", "ok_or_else", "flatten", "transpose",
        };

        // Exact copies from atto-common-source 56e7d6e6, in stdlib/alloc. They are compiled
        // only into a program that uses a member, as units of their own.
        private static readonly ResolvedSourceUnit[] SharedMemberUnits =
        [
            SharedMemberUnit("option_with", "Atto.Lib.Alloc.OptionWith", "8987a2bbaf01e19a76a0f20be3468692e25c1dd4b052a66582b4dfa44c02ccdc"),
            SharedMemberUnit("result_with", "Atto.Lib.Alloc.ResultWith", "eedcc2af1661f423e2a34ec5f1c6c80e933f0b345cf3cea0218657f91e62d038"),
        ];

        private static ResolvedSourceUnit SharedMemberUnit(string name, string resource, string sha256)
        {
            using var stream = typeof(OresStructuredParser).Assembly.GetManifestResourceStream(resource)
                ?? throw new InvalidOperationException("the compiler lacks its copy of " + name);
            using var bytes = new MemoryStream();
            stream.CopyTo(bytes);
            if (Convert.ToHexStringLower(SHA256.HashData(bytes.ToArray())) != sha256)
                throw new InvalidOperationException("the copy of " + name + " differs from atto-common-source");
            return new ResolvedSourceUnit(SharedPrefix + name, Encoding.UTF8.GetString(bytes.ToArray()), false, null, []);
        }

        private static bool NeedsSharedMembers(IReadOnlyList<ResolvedSourceUnit> units, SourceScope[] scopes) =>
            !units.Any(unit => unit.Identity.StartsWith(SharedPrefix, StringComparison.Ordinal)) &&
            scopes.Any(scope => Enumerable.Range(0, Math.Max(0, scope.Tokens.Count - 2)).Any(at => scope.Tokens[at].Text == "." &&
                scope.Tokens[at + 2].Text == "(" && SharedMembers.Contains(scope.Tokens[at + 1].Text)));

        private Value SharedMember(Value receiver, string member)
        {
            SourceScope unit = sourceByIdentity[SharedPrefix + (receiver.Type.Option ? "option_with" : "result_with")];
            string name = unit.Canonical(member);
            if (!templates.TryGetValue(name, out Template? template))
                throw Error("TAGGED", $"{DescribeType(receiver.Type)} has no member {member}");
            borrowObserver?.Unavailable("shared member requires its call graph");
            // One that holds only copyable values stays where it is, as in a match.
            receiver = CopyableSum(receiver.Type) && receiver.Mode != Access.Owned
                ? CheckArgument(receiver, receiver.Type, ParameterMode.Take) : ConsumeIntrinsicReceiver(receiver);
            Method body = InstantiateFunction(name, template, receiver.Type);
            string arguments = Arguments([.. body.Parameters.Skip(1)]);
            return new Value(body.Result, body.Result.Owned ? Access.Owned : Access.Value,
                $"NominalProgram.{CallableCode(body)}({receiver.Code}{(arguments.Length == 0 ? "" : ", " + arguments)})",
                Writable: body.Result.Owned && !body.Result.Shared);
        }
    }
}
