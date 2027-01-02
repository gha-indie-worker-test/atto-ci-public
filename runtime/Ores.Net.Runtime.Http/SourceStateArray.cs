namespace Ores.Net.Runtime.Http;

/// <summary>An <c>Array</c> or <c>InvertedArray</c> of a program whose actors keep
/// arrays in their state. While a state owns it, the first change of a turn
/// saves the contents, so that a failed turn can put them back. Any other array
/// has no owner, and pays one comparison for each change.</summary>
public abstract class SourceStateArray
{
    /// <summary>The same limit as in native programs.</summary>
    public const int MaximumElements = 1 << 20;

    private SourceActorState? _owner;
    private bool _saved;

    /// <summary>Called before each change of the elements.</summary>
    public void Writing()
    {
        if (_owner is null || _saved) return;
        _owner.ChangingArray();
        Save();
        _saved = true;
    }

    /// <summary>Called before an element is added to <paramref name="count"/> others.</summary>
    public void Growing(int count)
    {
        if (_owner is not null) RequireRoom(count);
        Writing();
    }

    /// <summary>How many elements there are.</summary>
    protected abstract int Count { get; }
    /// <summary>Copies the elements. The copy is kept for the next time.</summary>
    protected abstract void Save();
    /// <summary>Puts the saved elements back.</summary>
    protected abstract void Restore();

    internal void Attach(SourceActorState owner)
    {
        if (_owner is not null) throw new InvalidOperationException("An array in actor state has another owner");
        if (Count != 0) RequireRoom(Count - 1);
        _owner = owner;
        _saved = false;
    }

    internal void Detach() => _owner = null;
    internal void Commit() => _saved = false;

    internal void Rollback()
    {
        if (!_saved) return;
        Restore();
        _saved = false;
    }

    private static void RequireRoom(int count)
    {
        if (count >= MaximumElements)
            throw new InvalidOperationException($"An array in actor state holds at most {MaximumElements} elements");
    }
}
