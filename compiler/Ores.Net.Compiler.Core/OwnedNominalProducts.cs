namespace Ores.Net.Compiler;

// Tuples whose elements differ in type or are objects, such as `(int, Option<T>)`.
// Equal scalar elements keep the value storage of a fixed tuple.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string ProductName = "Product";
        private const int MaxProductArity = 16;
        private readonly HashSet<int> productArities = [];

        // The first element is Argument; the others are a linked list in Error.
        private NominalType ProductType(IReadOnlyList<NominalType> elements)
        {
            if (elements.Count < 2) throw Error("TYPE", "tuple type requires at least two elements");
            if (elements[0].Scalar && elements.All(element => element == elements[0]))
            {
                if (elements.Count > 64) throw Error("LIMIT", "a tuple of equal scalars has at most 64 elements");
                fixedTupleArities.Add(elements.Count);
                return new NominalType("Tuple", elements[0], Arity: elements.Count);
            }
            if (elements.Count > MaxProductArity) throw Error("LIMIT", $"a tuple has at most {MaxProductArity} elements");
            if (elements.FirstOrDefault(element => element.Void || ContainsNioOwner(element)) is { } refused)
                throw Error("TYPE", "a tuple cannot hold " + DescribeType(refused));
            productArities.Add(elements.Count);
            NominalType? rest = null;
            for (int at = elements.Count - 1; at > 0; at--) rest = new NominalType(ParameterListName, elements[at], rest);
            return new NominalType(ProductName, elements[0], rest, elements.Count);
        }

        private static string ProductTypeCode(NominalType product, Func<NominalType, string> code) =>
            $"GuestProduct{product.Arity}<{string.Join(", ", product.Elements.Select(code))}>";

        // Whether the brackets that were just opened hold more than one element.
        private bool AtTupleElements()
        {
            // `(try writech ch, value)` is one write in brackets.
            if (Current.Text == "writech" || Current.Text is "try" or "nb" or "nb!" && tokens[index + 1].Text == "writech") return false;
            // The commas between the arms of `match x over … end` belong to the match.
            var open = new Stack<string>();
            for (int at = index; tokens[at].Text.Length != 0; at++)
            {
                if (TypeListEnd(tokens, at, signature: false) is > 0 and int types) { at = types; continue; }
                switch (tokens[at].Text)
                {
                    case "(" or "[" or "{" or "over": open.Push(tokens[at].Text); break;
                    case "end": if (open.TryPeek(out string? arms) && arms == "over") open.Pop(); break;
                    case ")" or "]" or "}": if (!open.TryPop(out _)) return false; break;
                    case "," when open.Count == 0: return true;
                }
            }
            return false;
        }

        /// <summary>`(a, b)` or `Tuple.of(a, b)`, after the opening bracket.</summary>
        private Value TupleConstructor()
        {
            NominalType[]? wanted = expectedExpression is { IsTuple: true } expected ? [.. expected.Elements] : null;
            var types = new List<NominalType>();
            var elements = new List<string>();
            do
            {
                NominalType? known = wanted is not null && elements.Count < wanted.Length ? wanted[elements.Count] : null;
                Value element = Expression(expected: known);
                NominalType type = known ?? element.Type;
                element = CheckArgument(element, type, type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                types.Add(type);
                elements.Add(element.Code);
            } while (Take(",") && Current.Text != ")");
            Expect(")");
            NominalType product = ProductType(types);
            return new Value(product, product.Copy ? Access.Value : Access.Owned, $"new {TypeCode(product)}({string.Join(", ", elements)})");
        }

        // `val (a, b) = pair` takes the tuple apart, so each name owns its element.
        private void DestructureProduct(Value tuple, List<string> names, bool mutable, int indentation)
        {
            if (names.Count != tuple.Type.Arity) throw Error("TYPE", "tuple destructure must match fixed product arity");
            if (!tuple.Type.Copy) tuple = CheckArgument(ConsumeIntrinsicReceiver(tuple), tuple.Type, ParameterMode.ImplicitTake);
            string product = "__tuple_" + nextBinding++;
            Line(indentation, $"var {product} = {tuple.Code};");
            foreach (var (name, type, at) in names.Zip(tuple.Type.Elements, Enumerable.Range(0, names.Count)))
            {
                Binding slot = Bind(name, type, owner: type.Owned, mutable: mutable, writable: type.Owned && !type.Shared);
                Line(indentation, $"{TypeCode(type)} {slot.Code} = {product}.Item{at};");
            }
        }

        private void EmitProducts()
        {
            foreach (int arity in productArities.Order())
            {
                int[] slots = [.. Enumerable.Range(0, arity)];
                string parameters = string.Join(", ", slots.Select(at => $"T{at} item{at}"));
                Line(0, $"internal sealed class GuestProduct{arity}<{string.Join(", ", slots.Select(at => "T" + at))}>({parameters})");
                Line(0, "{");
                foreach (int at in slots) Line(1, $"internal readonly T{at} Item{at} = item{at};");
                Line(0, "}");
            }
        }
    }
}
