using System.Text;
using Ores.Net.Runtime.Http;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // What an operator compares before a deploy: the digest of each actor type's
        // code, and who sends and starts what. Two versions of a program that send each
        // other changed messages have to be switched in the right order.

        /// <summary>Each send in the generated code, by the number of its mark: to this
        /// actor type, or to every type that takes the message.</summary>
        private readonly List<(string? Actor, NominalType Message)> markedSends = [];

        private string SendMark(string actor, NominalType message) => Marked(actor, message);
        private string SendMark(NominalType message) => Marked(null, message);
        private string Marked(string? actor, NominalType message)
        {
            markedSends.Add((actor, message));
            return $"{ActorCodeDigests.Mark}{markedSends.Count - 1}{ActorCodeDigests.Mark}";
        }

        // Filled in by WithCodeDigests.
        private static string CodePlace(string actor) => $", Code = {Place(actor)}, ProgramCode = {Place(ActorCodeDigests.Outside)}";
        private static string Place(string name) => $"\"{ActorCodeDigests.Mark}{name}{ActorCodeDigests.Mark}\"";

        /// <summary>
        /// Lines with tabs between their fields; <c>-</c> is the code outside the actors:
        /// <c>main SHA256</c>, <c>actor NAME SHA256</c>, <c>takes ACTOR TYPE</c>,
        /// <c>sends FROM ACTOR TYPE</c> and <c>starts FROM ACTOR</c>. The other compilers
        /// print the same, but digests of two compilers cannot be compared.
        /// </summary>
        internal string ActorCode { get; private set; } = "";

        private string WithCodeDigests(string code)
        {
            LocalActor[] mail = [.. localActors.Values.Where(actor => actor.Mail is not null)];
            if (mail.Length + httpActors.Count == 0) return ActorCodeDigests.WithoutMarks(code);
            string Of(LocalActor actor) => QualifiedName(actor.Key, actor.Unit);
            var digests = ActorCodeDigests.Of(code, [
                .. mail.Select(actor => new ActorCodeDigests.Actor(Of(actor), [VersionIdentifier(actor.Key), FactoryIdentifier(actor.Key)],
                    [SpawnIdentifier(actor.Key), StartIdentifier(actor.Key), ReserveIdentifier(actor.Key)])),
                .. httpActors.Values.Select(actor => new ActorCodeDigests.Actor(actor.Key, [BindIdentifier(actor)], []))]);

            var text = new StringBuilder();
            void Put(params string[] fields) => text.AppendJoin('\t', fields).Append('\n');
            var takes = mail.SelectMany(actor => actor.Contracts.Keys.Select(type => (Actor: actor.Key, Name: Of(actor), Type: MessageText(type)))).ToArray();
            Put("main", digests[ActorCodeDigests.Outside].Sha256);
            foreach (string actor in mail.Select(Of).Concat(httpActors.Keys)) Put("actor", actor, digests[actor].Sha256);
            foreach (var (_, name, type) in takes) Put("takes", name, type);
            foreach (HttpActor actor in httpActors.Values) Put("takes", actor.Key, string.Concat(SourceActorContract.Requests(actor.Unary)));
            var lines = new SortedSet<string>(StringComparer.Ordinal);
            foreach (var (from, reached) in digests)
            {
                foreach (int mark in reached.Marks)
                {
                    var (to, message) = markedSends[mark];
                    string type = MessageText(message);
                    foreach (var target in takes.Where(known => to is null ? known.Type == type : known.Actor == to && known.Type == type))
                        lines.Add($"sends\t{from}\t{target.Name}\t{type}");
                }
                foreach (string to in reached.Starts) lines.Add($"starts\t{from}\t{to}");
            }
            foreach (string line in lines) Put(line);
            ActorCode = text.ToString();
            foreach (var (name, reached) in digests) code = code.Replace(Place(name), $"\"{reached.Sha256}\"");
            return ActorCodeDigests.WithoutMarks(code);
        }

        // `atto-deploy plan` reads the cases of an enum, in the form that every compiler prints.
        private string MessageText(NominalType type)
        {
            if (!type.Enum) return Definition(type);
            EnumDeclaration declared = EnumOf(type);
            return $"enum {QualifiedName(declared.Key, declared.Unit)}{{" + string.Join(",", declared.Variants.Select(variant =>
                variant.Name + "{" + string.Concat(variant.Fields.Select(field => $"{field.Name}:{Definition(field.Type)};")) + "}")) + "}";
        }
    }
}
