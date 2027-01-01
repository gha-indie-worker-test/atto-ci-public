"use strict";

// Keep each answer key, difficulty and walkthrough with its question when shuffling.
// Each Markdown list item traces one path. The hint leaves the last step open.
const invocationNote = "\n\n* A logical invocation stack records one call to an actor’s receive handler, including its arguments, local variables, nested calls and where to resume. If the handler pauses, that information stays with the call even if a different worker thread resumes it.";
const questions = [
  {
    level: "Easy",
    prompt: "What are the basic differences between an Atto actor and an Atto task?",
    correct: ["An actor keeps private state and receives messages through a mailbox", "A task does one piece of work and produces a result"],
    alternatives: ["A task has a mailbox where other code can send it messages", "Every actor needs its own operating-system thread"],
    hint: "Which one stays around to answer more requests?",
    explanation: "Think of an actor as a shop assistant who remembers things and keeps serving customers. A task is a single errand: it starts, does its work and hands back a result. A task has no mailbox. Many actors and tasks can share a small pool of threads.",
    diagram: `- **Actor** → _receives messages_ → keeps state for the next one
- **Task** → _does one job_ → returns a result`,
    example: `| Question | Actor | Task |
| --- | --- | --- |
| Mailbox? | Yes | None |
| Lifetime | Many messages | One job |
| Good for | Cart | Price lookup |`
  },
  {
    level: "Easy",
    prompt: "A shop must remember what is in a customer’s cart from one request to the next. Should the cart be an actor or a task?",
    correct: ["An actor, because it keeps its private state between messages"],
    alternatives: ["A task, because its mailbox stores the items", "A task, because it keeps running after it returns its result"],
    hint: "Which one is still there when the second request arrives?",
    explanation: "The cart must outlive any one request. An actor holds its state between messages, so AddItem can arrive now and GetTotal can arrive later. A task is finished once it returns.",
    diagram: `- **AddItem message** → _Cart handles it_ → item saved in private state
- **GetTotal message** → _same Cart handles it_ → total includes the saved item`
  },
  {
    level: "Easy",
    prompt: "Checkout needs to look up one exchange rate and then use it. Nothing has to be remembered afterwards. Which is the simpler fit?",
    correct: ["A task that looks up the rate and returns it"],
    alternatives: ["An actor that stays alive after the lookup to wait for more messages", "A supervisor that restarts after each lookup"],
    hint: "Is this a job with an end, or something that must stay available?",
    explanation: "This is one job with one answer, so a task fits. Checkout starts it, can do other work, and awaits the rate when it needs it. If many requests later need a shared cache of rates, an actor could own that cache.",
    diagram: `- **Checkout** → _starts a task_ → lookup runs
- **Finished lookup** → _await_ → exchange rate`
  },
  {
    level: "Easy",
    prompt: "How does other code get an answer from an Atto task, and how does it get one from an Atto actor?",
    correct: ["Await the task to get its result", "Send the actor a request message and wait for its reply"],
    alternatives: ["Read the actor’s private fields through its ActorRef", "Send a message to the task’s mailbox"],
    hint: "One gives back a result when it ends. The other answers messages.",
    explanation: "Awaiting a task pauses the caller until the result is ready, without tying up a thread. An ActorRef is an address for sending messages. It does not let other code read the actor’s fields or call its methods directly.",
    diagram: `- **Task** → _await_ → result
- **Actor** → _send a request_ → reply message`
  },
  {
    level: "Easy",
    prompt: "When does an Atto task end, and when does an Atto actor end?",
    correct: ["A task ends when its work returns, fails or is cancelled", "An actor can handle many messages until it is stopped or fails"],
    alternatives: ["An actor ends after it handles its first message", "A task waits for another job after it returns"],
    hint: "Compare one errand with a shop that stays open.",
    explanation: "A task’s life is as long as its one job. An actor stays available: after it handles a message, it can take the next one from its mailbox. Stopping it closes the mailbox to new messages and cleans up what it owns.",
    diagram: `- **Task lifetime** → _job finishes_ → task is done
- **Actor lifetime** → _message handled_ → ready for the next message`
  },
  {
    level: "Easy",
    prompt: "A Cart actor starts a task to calculate shipping. The task needs the cart’s weight, which is part of Cart’s private state. What should Cart do?",
    correct: ["Read the weight and give the task its own copy"],
    alternatives: ["Give the task a reference it can use to change Cart’s state", "Let the task read Cart’s fields through an ActorRef"],
    hint: "What can the task use safely even if the cart changes while it runs?",
    explanation: "The task can still be running after the cart changes. A copied number stays the same and cannot damage Cart’s state. Atto does not allow a task to capture an actor’s mutable state. When the task finishes, Cart can store the shipping price itself.",
    diagram: `- **Cart** → _copy the weight_ → task has its own value
- **Shipping task** → _return the price_ → Cart updates its own state`
  },
  {
    level: "Easy",
    prompt: "An app must resize 50 photos and show how many are finished. Which parts of this design use Atto tasks and actors well?",
    correct: ["Use tasks to resize the photos, with a limit on how many run at once", "Let one actor own the finished count and receive a message after each photo"],
    alternatives: ["Let all 50 tasks change one ordinary variable at the same time", "Start 50 actors that all write to the same private count"],
    hint: "Which part is a set of separate jobs, and which part must be remembered?",
    explanation: "Each resize is a separate job, so tasks fit. The count is shared information that changes over time, so give it one owner. Tasks and actors work well together: tasks do the work and an actor keeps track of it.",
    diagram: `- **Photo** → _resize in a task_ → finished image
- **Finished image** → _message to the counter actor_ → count goes up by one`
  },
  {
    level: "Easy",
    prompt: "A child task fails with an error nobody handles, and in another part of the program an actor fails. Who finds out in Atto’s design?",
    correct: ["The task’s failure goes to the parent scope that started it", "The actor’s failure goes to its supervisor, which can start a replacement"],
    alternatives: ["Both failures are ignored unless the program checks a log", "Every failed task is restarted automatically"],
    hint: "Who is responsible for each one?",
    explanation: "Both have someone responsible for them. A parent scope is the block of code that owns the task, and it learns about the failure even if the task’s handle was discarded. A supervisor watches its actors and follows a restart policy. The replacement actor is a new one, not the failed one carrying on.",
    diagram: `- **Failed task** → _report_ → parent scope
- **Failed actor** → _report_ → supervisor`
  },
  {
    level: "Easy",
    prompt: "What memory belongs to an Atto actor, and what belongs to a running Atto task?",
    correct: ["An actor owns a private heap that lasts from one message to the next", "A task has its own logical call stack for local variables and the next step to run"],
    alternatives: ["All tasks share one call stack", "Every actor can write to every other actor’s heap"],
    hint: "Which memory must last between messages, and which is needed only until the job is done?",
    explanation: "The actor’s heap holds what it must remember, such as the items in a cart. The task’s call stack holds what one job needs while it runs or waits. That stack is no longer needed once the task has finished and cleaned up.",
    diagram: `- **Actor** → _remember between messages_ → private heap
- **Task** → _remember where this job is_ → own logical call stack`
  },
  {
    level: "Easy",
    prompt: "Swift and Atto both have actors. What is similar, and what is different?",
    correct: ["Both make actors part of the language", "Both can let an actor start other work while an earlier call or message is waiting", "Swift code calls an actor’s methods with await, while Atto code sends a message to an ActorRef"],
    alternatives: ["Swift gives every actor a separate heap"],
    hint: "Compare how you talk to the actor and where its objects live.",
    explanation: "Both languages protect an actor’s state from being changed by two pieces of code at once. In both, state may have changed by the time a paused handler resumes, so check it again. Swift actors live in the program’s shared heap. Atto’s design gives each actor its own. A serial Atto actor finishes one message before it starts the next.",
    diagram: `- **Swift caller** → _await a method call_ → actor’s result
- **Atto caller** → _send to an ActorRef_ → actor’s mailbox`
  },
  {
    level: "Easy",
    prompt: "A Java team uses Akka for actors. How does that differ from writing actors in Atto?",
    correct: ["Akka is a library added to Java or Scala, while actors are part of the Atto language", "Java allows an Akka message to contain an object that both actors can change, while Atto’s compiler is designed to reject that"],
    alternatives: ["Akka gives every actor its own Java Virtual Machine", "Atto actors can only communicate by sharing memory"],
    hint: "Who can check that two actors do not share something they both change?",
    explanation: "Akka tells programmers to send immutable messages, but the Java compiler does not enforce it. Because actors are built into Atto, its compiler can know where one actor ends and another begins, and check what crosses between them.",
    diagram: `- **Akka on Java** → _keep messages immutable_ → rule the programmer follows
- **Atto** → _keep actor state private_ → rule the compiler is designed to check`
  },
  {
    level: "Easy",
    prompt: "Elixir and Atto both use message passing. Which statements are true?",
    correct: ["Both keep one process’s or actor’s state private from the others", "Elixir runs on the BEAM virtual machine, while Atto aims to compile programs ahead of time", "An Elixir mailbox can hold any kind of value, while Atto is designed to check message types when compiling"],
    alternatives: ["Elixir processes normally change each other’s variables directly"],
    hint: "Compare where the code runs and when a wrong message is noticed.",
    explanation: "Elixir and Atto share the idea of isolated processes or actors that send messages and have supervisors. Elixir matches messages by shape while the program runs. Atto’s goal is to catch a message of the wrong type before the program starts.",
    diagram: `- **Elixir message** → _match while running_ → handled, or left in the mailbox
- **Atto message** → _check type while compiling_ → accepted, or a compiler error`
  },
  {
    level: "Easy",
    prompt: "Two requests add to the same page-view count at the same time. How does an ordinary Java field compare with state inside an Atto actor?",
    correct: ["In Java, two threads can overwrite each other’s update unless you use a lock or an atomic type", "In Atto, a critical-write lets only one handler change the actor’s count at a time"],
    alternatives: ["Java makes count++ safe across threads automatically", "In Atto, each request changes the count directly from outside the actor"],
    hint: "What happens if both requests read 7 before either one writes 8?",
    explanation: "Adding one means reading the old value and writing a new one. In Java, two threads can both read 7 and both write 8, which loses a view. In Atto the count is private. Handlers change it through critical-write, so the second change sees the first and the count becomes 9.",
    diagram: `- **Two Java threads** → _both read 7_ → 8, one update lost
- **Two Atto handlers** → _write one at a time_ → 9, both counted`
  },
  {
    level: "Easy",
    prompt: "A function starts background work and returns without waiting for it. Compare a Go goroutine with an Atto task whose handle is discarded using do nb. What happens to the work?",
    correct: ["The goroutine keeps running on its own unless your code tells it to stop or the program exits", "The Atto task still belongs to its parent scope, which cannot finish until the task has ended"],
    alternatives: ["Go cancels the goroutine as soon as the function returns", "Atto lets the task run forever with nobody responsible for it"],
    hint: "After the function returns, is anyone still responsible for the work?",
    explanation: "In Go, a forgotten goroutine can keep running and hold memory. This is called a goroutine leak. Go programmers use tools such as context and WaitGroup to prevent it. Atto’s proposed do nb throws away the handle but not the responsibility: the parent scope waits for the task, or cancels it and waits for it to stop.",
    diagram: `- **Go function returns** → _goroutine continues_ → your code must track it
- **Atto scope reaches its end** → _task still running_ → wait, or cancel first`
  },
  {
    level: "Easy",
    prompt: "A customer lookup might find nobody. How do Java and Atto usually represent that?",
    correct: ["A Java method can return null, and using it without checking can throw a NullPointerException", "An Atto function returns an Option, which is either Some customer or None"],
    alternatives: ["Atto returns null and expects the caller to remember to check", "The Java compiler rejects every method that might return null"],
    hint: "Can you tell from the return type that the customer might be missing?",
    explanation: "Atto has no null. A return type of Option<Customer> tells the caller that the customer may be missing, and the caller must take the value out before using it. Java also has an Optional type, but ordinary object references can still be null.",
    diagram: `- **Java lookup** → _nobody found_ → may return null
- **Atto lookup** → _nobody found_ → None`
  },
  {
    level: "Easy",
    prompt: "JavaScript lets you write if (count), where 0 counts as false. What do you write in Atto?",
    correct: ["A condition that is true or false, such as count > 0"],
    alternatives: ["The same thing, because 0 also counts as false in Atto", "Nothing, because Atto has no conditions"],
    hint: "What type must an Atto condition have?",
    explanation: "JavaScript turns other values into true or false for you. That is short, but an empty string and 0 are both treated as false, which can hide a mistake. Atto requires a bool, so you say exactly what you mean.",
    diagram: `- **JavaScript count of 0** → _converted for you_ → false
- **Atto count of 0** → _compare it yourself_ → count > 0 is false`
  },
  {
    level: "Easy",
    prompt: "A program passes text to a function that expects a whole number. When do you normally find out in Python, and when in Atto?",
    correct: ["In Python, when that line runs. In Atto, when the program is compiled."],
    alternatives: ["In both languages, only after the program has been released", "In Python, when the file is saved. In Atto, when that line runs."],
    hint: "Which language checks types before the program starts?",
    explanation: "Python does not enforce type hints when it runs, so the mistake shows up only if that line is reached and the value causes an error. A separate tool such as mypy can find it earlier. Atto’s compiler checks types first and refuses to build the program.",
    diagram: `- **Python** → _run the program_ → error if that line fails
- **Atto** → _compile the program_ → error before it starts`
  },
  {
    level: "Easy",
    prompt: "TypeScript and Atto both check types before a program runs. What happens to the program next?",
    correct: ["TypeScript’s types are normally removed, and the resulting JavaScript runs in an engine such as V8", "Atto aims to use the checked types to produce native code or WebAssembly ahead of time"],
    alternatives: ["TypeScript checks every value against its type while the program runs", "Atto turns every program into JavaScript"],
    hint: "Which program is still JavaScript after its types have been checked?",
    explanation: "TypeScript helps you catch mistakes while editing and building. Its types usually leave no trace in the JavaScript, so data from outside, such as a web response, still needs its own check. Atto’s compiler can also use types to decide how values are laid out in memory. Outside data must be checked there too.",
    diagram: `- **TypeScript** → _check, then remove types_ → JavaScript
- **Atto** → _check, then compile_ → native code or WebAssembly`
  },
  {
    level: "Easy",
    prompt: "A program has finished with a block of memory. Who arranges for it to be freed in C, and who does in Atto?",
    correct: ["In C, the programmer calls free. In Atto, the compiler aims to work out where cleanup belongs."],
    alternatives: ["In both languages, a garbage collector pauses the program to find it", "In C, the compiler adds free. In Atto, the programmer must call free every time."],
    hint: "Which language checks who owns each value?",
    explanation: "In C, forgetting to call free leaks memory, and using memory after freeing it is a serious bug. Atto’s design tracks which part of the program owns each value, so the compiler can arrange the cleanup and reject code that would use the value afterwards.",
    diagram: `- **C** → _programmer calls free_ → memory released
- **Atto** → _compiler follows ownership_ → memory released`
  },
  {
    level: "Easy",
    prompt: "A payment is declined, which is a failure the program should expect. Which descriptions of handling it are correct?",
    correct: ["Go usually returns an error value next to the result", "Rust usually returns a Result that is either Ok or Err", "Atto can return a Result, or throw an Error for a caller to catch"],
    alternatives: ["Rust usually throws an exception for a caller to catch"],
    hint: "Which languages return the failure like any other value?",
    explanation: "Go and Rust treat an expected failure as a returned value. Atto supports that style and also has throw with try and catch, like Java or C#. A panic is different in Atto: ordinary catch does not stop it, and inside an actor the supervisor decides what happens next.",
    diagram: `- **Go** → _return two values_ → result and error
- **Rust** → _return one value_ → Ok or Err
- **Atto** → _return or throw_ → Result or caught Error`
  },
  {"level":"Easy","prompt":"How do Rust actor frameworks such as Actix and Ractor differ from Atto's actor-native design?","correct":["Actix and Ractor provide actor abstractions through Rust libraries","Atto targets compiler-enforced actor-local mutable ownership domains","Both approaches can support typed messages and actor scheduling"],"alternatives":["Using Actix or Ractor automatically gives all Rust objects separate actor heaps"],"hint":"Compare language guarantees, library or runtime services, and what is actually enforced.","explanation":"Rust libraries can enforce useful API-level contracts, but ordinary Rust still permits shared memory. Atto aims to make actor ownership, message boundaries, execution effects and lifecycle semantics visible to the compiler. This may enable finer incremental compilation and compositional proofs; it does not mean libraries cannot implement isolation.","diagram":"- **Rust** → _Actix or Ractor_ → library actors\n- **Atto** → _language and compiler_ → native actors"},
  {"level":"Easy","prompt":"How does Microsoft Orleans compare with Atto's actor model?","correct":["Orleans provides virtual actors called grains on .NET","Orleans can activate grains on demand and supports configurable persistence","Atto targets language-native actors with private mutable heaps and compiler-managed guest reclamation"],"alternatives":["Every Orleans grain has a separate heap enforced by the C# type system"],"hint":"Compare language guarantees, library or runtime services, and what is actually enforced.","explanation":"Orleans offers location-transparent virtual actors, activation and persistence through a framework. Atto aims to integrate actor ownership and execution semantics into the language, with Theatre and Fabric providing platform services. Neither automatic activation nor persistence alone establishes heap isolation or recovery correctness.","diagram":"- **.NET application** → _Orleans framework_ → virtual grains\n- **Atto program** → _native actor semantics_ → actor ownership domain"},
  {"level":"Easy","prompt":"What do Pony and Atto have in common, and how do their memory-management designs differ?","correct":["Both make actors a fundamental language construct","Pony uses reference capabilities to constrain aliasing and message sharing","Pony uses actor-local garbage collection; Atto targets compiler-managed reclamation without tracing guest GC"],"alternatives":["Both execute multiple behaviors concurrently within each actor by default"],"hint":"Compare language guarantees, library or runtime services, and what is actually enforced.","explanation":"Pony is a genuine actor-native language, not a framework. Reference capabilities enable safe sharing and transfer; actor behaviors execute sequentially. Atto targets concurrent handlers by default with an explicit serial option and ownership-based reclamation. Both designs offer useful boundaries for reasoning, but their memory and execution contracts differ.","diagram":"- **Pony actor** → _reference capabilities and GC_ → safe actor state\n- **Atto actor** → _ownership and compiler cleanup_ → zero tracing guest GC target"},
  {"level":"Intermediate","prompt":"Why would making Rust actor-native with Atto-style private heaps be more difficult than adding an actor library?","correct":["Existing Rust permits shared mutable memory through Arc and Mutex","Compiler, allocation, ownership and runtime contracts would need coordinated changes","Existing libraries and FFI would need compatibility rules for actor-local references"],"alternatives":["Rust lacks the ability to express typed messages or implement actor schedulers"],"hint":"Compare language guarantees, library or runtime services, and what is actually enforced.","explanation":"Rust already supports actor libraries and safe concurrency. Making private mutable actor heaps a language-level guarantee requires defining allocation domains, cross-actor ownership transfer, escape restrictions, host calls and scheduling. An opt-in actor subsystem is possible; imposing these restrictions on existing Rust code globally would be much harder. Actor boundaries could also help incremental analysis and proofs.","diagram":"- **Existing Rust** → _shared-memory contracts_ → compatibility constraints\n- **Native actor isolation** → _compiler and runtime changes_ → stronger structural boundary"},
  {"level":"Easy","prompt":"What do Rust and Atto's target design have in common for memory management?","correct":["Both aim to reclaim owned memory without requiring a tracing garbage collector"],"alternatives":["Both require a tracing collector for every object","Both require programmers to manually free every allocation"],"hint":"Think about ownership and cleanup.","explanation":"Rust uses ownership and Drop; Atto targets compiler-managed reclamation. Neither design requires a tracing guest collector.","diagram":"- **Ownership** → _cleanup_ → reclamation\n- **Rust or Atto value** → _owner is finished_ → memory can be reclaimed"},
  {"level":"Easy","prompt":"How does Atto's actor model differ from ordinary Rust threads?","correct":["Atto actors have private mutable heaps and communicate through typed messages"],"alternatives":["Rust threads necessarily have separate heaps","Atto actors are ordinary shared-memory threads"],"hint":"Can threads in a Rust process share an Arc?","explanation":"Rust supports safe shared memory using types such as Arc and Mutex. Atto adds actor-local ownership domains; Rust can implement actors using libraries.","diagram":"- **Actor** → _message boundary_ → private state\n- **Rust threads** → _share an Arc_ → same heap object"},
  {"level":"Easy","prompt":"Is an actor framework built into the Rust language in the same way actors are intended to be in Atto?","correct":["No; Rust generally uses libraries for actor frameworks"],"alternatives":["Yes; every Rust struct is an actor","Yes; Rust threads are automatically supervised actors"],"hint":"Distinguish language constructs from libraries.","explanation":"Atto is actor-native by design. Rust supports actor libraries but does not make actors a core language construct.","diagram":"- **Rust** → _actor framework_ → library\n- **Atto** → _define actor_ → language construct"},
  {"level":"Easy","prompt":"How does an ordinary Java object differ from an Atto actor?","correct":["Java objects typically share a managed heap; Atto actors own private mutable heaps"],"alternatives":["Every Java object has its own private heap","Every Atto actor must run in a separate JVM"],"hint":"Think about references between objects.","explanation":"Ordinary Java references can point into a shared heap. Atto's actor ownership boundaries constrain mutable references crossing actors.","diagram":"- **Java object** → _references_ → shared heap\n- **Atto actor** → _owns its objects_ → private mutable heap"},
  {"level":"Easy","prompt":"What is a memory-management goal that distinguishes Atto from typical Java execution?","correct":["Compiler-managed reclamation without tracing guest garbage collection"],"alternatives":["Mandatory manual free calls for all objects","A separate tracing garbage collector for each actor"],"hint":"Think about when unreachable objects are reclaimed.","explanation":"Typical Java uses garbage collection. Atto targets ownership-based reclamation even when hosted on a managed platform; backend qualification is separate.","diagram":"- **Atto ownership** → _cleanup_ → zero tracing guest GC\n- **Java object** → _becomes unreachable_ → garbage collector reclaims it"},
  {"level":"Easy","prompt":"Does Atto's actor-native design mean classes and interfaces are unnecessary?","correct":["No; classes and interfaces remain useful within actor-based programs"],"alternatives":["Yes; every class must be replaced by an actor","Yes; interfaces are only supported by Java"],"hint":"Consider representation versus execution boundaries.","explanation":"Classes and interfaces describe data, behavior and contracts. Actors additionally provide execution, ownership and lifecycle boundaries.","diagram":"- **Class** → _representation_ → local behavior\n- **Actor** → _execution and ownership_ → isolated state and mailbox"},
  {"level":"Easy","prompt":"What fundamental feature do Erlang processes and Atto actors share?","correct":["Isolated process or actor state and message passing"],"alternatives":["A single mutable heap shared by every actor","A requirement for one operating-system thread per actor"],"hint":"Think about how two actors communicate.","explanation":"Erlang processes and Atto actors isolate mutable state and communicate by messages; implementations may share immutable data safely.","diagram":"- **Actor A** → _message_ → Actor B\n- **Erlang process A** → _message_ → Erlang process B"},
  {"level":"Easy","prompt":"How does Atto's default actor execution differ from a conventional Erlang receive loop?","correct":["Atto targets concurrent handlers by default; a conventional Erlang process executes sequentially"],"alternatives":["Both require every message handler to run simultaneously","Atto actors cannot be configured for serial execution"],"hint":"Consider what happens while a handler is suspended.","explanation":"Atto supports explicit serial actors as well as concurrent actors. Erlang processes execute sequentially, though many processes run concurrently.","diagram":"- **Atto actor** → _dispatch mode_ → concurrent by default\n- **Erlang process** → _receive loop_ → one message at a time"},
  {"level":"Easy","prompt":"What is a major difference between Atto's memory goal and ordinary Erlang process memory management?","correct":["Atto targets compiler-managed reclamation; Erlang normally garbage-collects process heaps"],"alternatives":["Erlang requires manual free calls","Atto requires tracing collection of every actor heap"],"hint":"Both isolate state, but how is memory reclaimed?","explanation":"Erlang normally uses per-process garbage collection. Atto aims for zero tracing guest GC through ownership and compiler-managed reclamation.","diagram":"- **Erlang process** → _heap cleanup_ → garbage collection\n- **Atto actor heap** → _ownership-based cleanup_ → compiler-managed reclamation"},
  {"level":"Easy","prompt":"What is a basic difference between Node.js and Atto's intended execution model?","correct":["Node.js typically uses a JavaScript event loop per isolate; Atto targets actor-native concurrent execution"],"alternatives":["Node.js runs every JavaScript callback on its own thread","Atto requires a single global event loop"],"hint":"Think about callback execution and actor scheduling.","explanation":"Node.js can use worker threads and native thread pools. Atto's actor model makes isolated actor execution and concurrent dispatch explicit.","diagram":"- **Node.js** → _JavaScript callbacks_ → event loop\n- **Atto** → _actor handlers_ → scheduled across a thread-pool"},
  {"level":"Easy","prompt":"How does Atto's memory goal differ from typical Node.js JavaScript execution?","correct":["Atto targets compiler-managed reclamation; JavaScript uses garbage collection"],"alternatives":["Node.js requires explicit free for every object","Atto uses the V8 garbage collector for every actor"],"hint":"Think about object lifetime.","explanation":"V8 manages JavaScript objects with garbage collection. Atto's target is zero tracing guest GC, independent of host implementation.","diagram":"- **JavaScript object** → _lifetime_ → GC\n- **Atto value** → _ownership_ → compiler-managed cleanup"},
  {"level":"Easy","prompt":"Can both Node.js and Atto handle other work while waiting for network I/O?","correct":["Yes; asynchronous I/O can allow other work to proceed"],"alternatives":["No; Node.js always blocks its event loop on network I/O","No; Atto must dedicate a blocked thread to every request"],"hint":"Think about waiting without occupying a thread.","explanation":"Both can support nonblocking I/O; Atto additionally targets explicit suspension contracts and actor-local ownership.","diagram":"- **Network request** → _suspend or callback_ → other work\n- **Network reply** → _resume or callback_ → finish the request"},
  {"level":"Easy","prompt":"How does an ordinary Go goroutine differ from an Atto actor?","correct":["An actor owns a private mutable heap; goroutines can share process memory"],"alternatives":["Every goroutine has a private heap","Atto actors cannot communicate by messages"],"hint":"Distinguish a stack from a heap.","explanation":"Go goroutines have their own stacks but may share heap objects. Atto adds an actor ownership boundary.","diagram":"- **Goroutine** → _references_ → shared heap\n- **Atto actor** → _ownership boundary_ → private mutable heap"},
  {"level":"Easy","prompt":"What compilation goal distinguishes Atto from typical CPython execution?","correct":["Atto targets ahead-of-time compilation of guest programs"],"alternatives":["Atto requires interpreting guest source at runtime","CPython normally compiles all programs directly to native machine code ahead of time"],"hint":"Think about when executable code is produced.","explanation":"CPython normally executes bytecode in a virtual machine; Atto targets AOT guest execution across supported backends.","diagram":"- **Atto source** → _AOT compiler_ → executable\n- **Python source** → _CPython bytecode_ → virtual machine runs it"},
  {
    "level": "Intermediate",
    "prompt": "Why might Atto's separate actor heaps help make compilation faster, beyond package and namespace boundaries?",
    "correct": [
      "Actor boundaries add finer-grained units for incremental analysis and compilation",
      "Private mutable heaps and typed messages can reduce cross-actor alias and escape analysis"
    ],
    "alternatives": [
      "Each actor must be compiled into a separate operating-system process",
      "Actor isolation guarantees faster compilation for every program"
    ],
    "hint": "Think about how far a compiler must follow references after a private implementation changes.",
    "explanation": "Packages and namespaces organize source dependencies. Actor boundaries additionally constrain mutable ownership and communication, potentially allowing smaller analysis units, parallel compilation and reuse of unaffected results. This is a design opportunity, not a measured universal speedup; changed contracts, inlining and other dependencies may still require rebuilding.",
    "diagram": "- **Package** → _namespace dependency_ → source boundary\n- **Actor** → _private heap and typed messages_ → finer analysis boundary\n- **Private edit** → _unchanged dependency contracts_ → potential reuse"
  },
  {
    "level": "Advanced",
    "prompt": "Why are Atto actors a particularly useful foundation for proof-based programming and formal methods?",
    "correct": [
      "Private heaps and actor-owned execution stacks constrain interference",
      "A logical receive entry point and typed messages expose state transitions",
      "Actor contracts can support compositional verification"
    ],
    "alternatives": [
      "A single receive entry point makes every concurrent handler atomic"
    ],
    "hint": "Consider what a verifier needs to know about state, inputs and other components.",
    "explanation": "An actor is a general state transition system, not necessarily finite or serial. Its ownership boundary and message interface support local invariant proofs and composition through explicit contracts. Rebeca and Timed Rebeca provide research precedent for actor-based model checking. Atto's concurrent-by-default actors still require interference, suspension and protocol proofs; local correctness alone does not establish global correctness.",
    "diagram": "- **Actor heap and stacks** → _ownership boundary_ → local proof domain\n- **Typed receive** → _state transition_ → invariant obligation\n- **Actor contracts** → _assume-guarantee composition_ → system proof obligations"
  },
  {
    level: "Easy",
    prompt: "A project still ships Oreslang fixtures. Which migration choices preserve compatibility?",
    correct: ["Use .atto for new files", "Keep pinned .ores fixtures intact", "Preserve published wire identifiers"],
    alternatives: ["Rename published wire identifiers along with user-facing branding"],
    hint: "Which names do existing clients depend on?",
    explanation: "Atto was formerly Oreslang. An old client still sends the original identifier, so changing the brand must preserve the protocol it speaks.",
    diagram: `- **New file** → _choose suffix_ → .atto
- **Old fixture** → _preserve bytes_ → .ores`,
    example: `| Found in | Example | Contributor action |
| --- | --- | --- |
| Current guide | Oreslang | Use AttoLang |
| Legacy test | demo.ores | Keep filename |
| Runtime docs | OresVM | Keep name |`
  },
  {
    level: "Easy",
    prompt: "Which CLI command do you type in a terminal before the build or run subcommand to build or run an Atto program?",
    correct: ["atto"],
    alternatives: ["attoc", "atto-format"],
    hint: "Which tool can both build a program and launch it?",
    explanation: "The main command-line interface (CLI) is atto. Type atto build to build the program or atto run to build and launch it. The attoc command invokes the compiler on supported backends, and atto format invokes the atto-format tool to format source code.",
    diagram: `- **Terminal** → _build and run commands_ → atto
- **Compiler** → _code generation_ → attoc
- **Formatter** → _source formatting_ → atto-format`
  },
  {
    level: "Advanced",
    prompt: "A client imports a proposed .atto.h header. What must it check before calling a native library?",
    correct: ["Target layout and calling convention", "Ownership and borrow lifetimes", "Declared effects and runtime ABI"],
    alternatives: ["The private field layout behind every opaque handle"],
    hint: "What must both sides agree on when passing a buffer?",
    explanation: "A matching symbol can still accept a differently laid out buffer or retain it too long. Reject unsupported contracts.",
    diagram: `- **Buffer** → _how passed?_ → layout and ABI
- **Buffer** → _who frees it?_ → ownership contract`
  },
  {
    level: "Advanced",
    prompt: "An Atto library exports a function that returns a borrowed buffer. How should the compiler generate its proposed .atto.h native header for clients without the library source?",
    correct: ["Use validated exports and the target ABI. Record how the call works, how the buffer is represented and how long the caller may use it."],
    alternatives: [
      "Emit the symbol and pointer width. The client can infer the borrow lifetime from the address.",
      "Derive the header from the build machine’s layout, even when cross-compiling for a different target.",
      "Run the library with sample inputs and infer ownership from which buffers survive each call."
    ],
    hint: "What must the caller know to avoid both a binary mismatch and a use after the buffer’s owner closes?",
    explanation: "A pointer can have the right size and still be unsafe to use. If a view expires when its owner closes, the client must know that before it stores or returns the view.\n\nThe proposed compiler emits a deterministic, versioned interface from checked declarations. It records target layout, calling convention, parameter and result representations, ownership, effects and error handling. Reject unsupported representations and duplicate exports. A client checks compatibility with the provider separately. Reading the header executes no library code.",
    diagram: `- **Borrowed buffer** → _check lifetime_ → safe duration of access
- **Native call** → _check target ABI_ → correct layout and calling convention`,
    example: `| Contract | Client needs | Prevents |
| --- | --- | --- |
| ABI | Layout | Wrong offsets |
| Borrow | Lifetime | Stale access |
| Effects | May suspend | Invalid call |`
  },
  {
    level: "Intermediate",
    prompt: "Which generated files describe a library’s semantic interface under the proposals?",
    correct: [".attoh for human readers", ".attoi for tools"],
    alternatives: [".atto.h for native linking", ".atto for editable source"],
    hint: "Who consumes each generated artifact?",
    explanation: "The semantic report and machine metadata come from the same declarations. Native linking uses a separate ABI header.",
    diagram: `- **Resolved API** → _human review_ → .attoh
- **Resolved API** → _tool input_ → .attoi`
  },
  {
    level: "Easy",
    prompt: "How does an Atto actor differ from an ordinary instance of a class?",
    correct: [
      "It has its own private heap",
      "Each active call to its receive handler has its own logical invocation stack*",
      "It communicates with other actors by passing messages instead of sharing mutable memory",
      "It is a unit of concurrency that an M:N scheduler can run on a thread-pool"
    ],
    alternatives: ["It needs a dedicated OS thread", "Other actors can directly modify its fields"],
    hint: "When a worker thread switches from one actor to another, what stays with the first actor?",
    explanation: "An ordinary method runs on the caller’s stack. An Atto actor has a private heap and a separate stack for each active receive call. Other actors send it messages to request changes. M:N means the runtime can schedule many actors across a smaller thread-pool." + invocationNote,
    diagram: `- **Actor** → _stores state in_ → private heap
- **Paused handler** → _keeps its place on_ → its own stack
- **Sender** → _delivers a message to_ → actor mailbox
- **Scheduler** → _assigns ready actors to_ → available worker threads`
  },
  {
    level: "Easy",
    prompt: "Go advises, “Don’t communicate by sharing memory. Share memory by communicating.” A counter actor owns a count. Which actions follow this advice in Atto?",
    correct: [
      "A client sends an increment message to the counter’s mailbox",
      "The counter updates its private count when it handles the message",
      "The counter replies with the new count as a value"
    ],
    alternatives: [
      "The counter sends clients a mutable pointer to its count",
      "Clients take turns locking and updating a shared counter variable"
    ],
    hint: "Who needs permission to change the count, and who only needs to know the result?",
    explanation: "If the count starts at 4, a client can ask for an increment and receive 5. Only the counter actor writes its state. The client gets the result without gaining access to the actor’s memory.",
    marbles: {
      title: "One increment, one reply",
      lanes: [
        ["Client", "Ask", "", "Get 5"],
        ["Counter", "4", "Add 1", "Send 5"]
      ]
    },
    diagram: `- **Client** → _sends increment_ → counter mailbox
- **Counter** → _adds one to 4_ → private count of 5
- **Counter** → _replies with 5_ → client receives a value`
  },
  {
    level: "Easy",
    prompt: "All shared actors in the same Atto VM use the same thread-pool. Cart and Checkout are both shared actors. If a worker thread runs Cart and then Checkout, what stays private to each actor?",
    correct: [
      "Each actor’s heap and the mutable data stored in it",
      "The logical invocation stack* of each active receive call"
    ],
    alternatives: [
      "A dedicated worker thread that only that actor can use",
      "A separate thread-pool for each actor"
    ],
    hint: "When a worker thread switches from Cart to Checkout, should Checkout be able to read Cart’s shopping list or the local variables of Cart’s paused handler?",
    explanation: "All shared actors in one Atto VM share its thread-pool, whether or not they belong to the same ActorGroup. Each actor has its own heap, and each active receive call has its own stack. Running on a thread that previously ran Cart gives Checkout no access to Cart’s private data." + invocationNote,
    diagram: `- **Cart** → _runs on worker thread 1_ → uses Cart’s heap and stack
- **Checkout** → _runs next on worker thread 1_ → uses Checkout’s heap and stack`
  },
  {
    level: "Intermediate",
    prompt: "A supervisor manages three child actors. Which responsibilities belong to that relationship?",
    correct: ["Track the children", "Apply a restart policy after failure"],
    alternatives: ["Select recipients for group broadcasts", "Decide the dispatch order of ordinary application messages"],
    hint: "Who decides what happens after a child fails?",
    explanation: "Supervision records lifecycle authority. The scheduler assigns tasks to worker threads and ordinary messages follow their delivery routes.",
    diagram: `- **Child** → _failure notice_ → supervisor
- **Supervisor** → _apply policy_ → restart or stop`
  },
  {
    level: "Easy",
    prompt: "The Orders actor supervises two child actors, Payment and Shipping. Which data belongs in the Orders actor’s private heap?",
    correct: ["Orders’ own application data, such as its list of pending orders"],
    alternatives: ["Payment’s private payment records and Shipping’s private delivery records", "The Atto runtime’s registry of child actors supervised by Orders"],
    hint: "Does the authority to restart a child actor also give Orders access to that actor’s private data?",
    explanation: "Orders keeps its pending orders in its own heap. Payment and Shipping each have a separate private heap. Orders can supervise and restart those child actors without owning their data. The Atto runtime keeps the record of which actors Orders supervises.",
    diagram: `- **Orders actor** → _stores pending orders_ → Orders heap
- **Payment actor** → _stores payment records_ → Payment heap
- **Shipping actor** → _stores delivery records_ → Shipping heap
- **Atto runtime** → _tracks who supervises whom_ → child registry`
  },
  {
    level: "Easy",
    prompt: "A server checks 100 delivery prices at once. One version uses Atto tasks and another uses Rust tasks on the Tokio runtime. What can both versions do while waiting for network replies?",
    correct: [
      "Run many tasks on a smaller thread-pool",
      "Pause a task waiting for an asynchronous read so its worker thread can run another ready task"
    ],
    alternatives: [
      "Give each task its own actor mailbox automatically",
      "Keep a worker thread free for other tasks while that same thread is blocked inside a synchronous read"
    ],
    hint: "What happens to the thread when a task yields while waiting for data? What if the thread itself is blocked?",
    explanation: "Atto and Tokio both schedule lightweight tasks. When a network read is pending, the task can save its progress and yield. The same thread can then check another price. A blocking read ties up that thread. Starting a task in either system does not automatically create an actor.",
    diagram: `- **Atto task** → _wait for an asynchronous read_ → thread can run another task
- **Rust task on Tokio** → _yield while waiting for data_ → thread can run another task
- **Blocking read** → _hold the thread_ → other tasks need another thread or must wait`
  },
  {
    level: "Easy",
    prompt: "Checkout starts a task to save a receipt and discards the handle used to wait for it. How does Atto’s proposed do nb behavior compare with dropping the JoinHandle returned by Rust’s tokio::spawn?",
    correct: [
      "In Atto, the parent scope remains responsible for the receipt task even after discarding its handle",
      "In Tokio, dropping the JoinHandle detaches the task, so it can keep running after Checkout returns"
    ],
    alternatives: [
      "Both runtimes cancel the receipt task immediately when the handle is discarded",
      "Dropping a Tokio JoinHandle makes Checkout wait until the receipt is saved"
    ],
    hint: "If Checkout finishes first, which runtime still requires the parent scope to account for the unfinished receipt task?",
    explanation: "A handle lets the caller wait for a result. Under Atto’s proposed structured task rules, the parent scope must wait for the child to finish or ensure cancellation has stopped it. Tokio lets a detached task continue independently while the runtime is running. Dropping its handle gives up the ability to join it.",
    diagram: `- **Atto** → _discard the task handle_ → parent remains responsible
- **Rust with Tokio** → _drop the JoinHandle_ → task can outlive the caller`
  },
  {
    level: "Easy",
    prompt: "Checkout needs the current cart total. Cart is an Atto actor in one implementation and an Erlang process in another. How can Checkout ask for the total in each version?",
    correct: [
      "In Atto, send a GetTotal message using Cart’s ActorRef",
      "In Erlang, send a request message to Cart’s process identifier (PID)",
      "In both versions, Cart can read its own state and send the total back in a reply"
    ],
    alternatives: [
      "Use the ActorRef or PID to read Cart’s private memory directly",
      "Assume sending the request means Cart has already calculated the total"
    ],
    hint: "Does knowing where to send a request also give Checkout access to the data used to answer it?",
    explanation: "An Atto ActorRef and an Erlang PID both let Checkout address a message to Cart. Cart handles the request and can reply to Checkout. Delivery and processing are separate steps, so Checkout needs the reply to learn the total.",
    diagram: `- **Atto** → _send GetTotal via ActorRef_ → Cart actor’s mailbox
- **Erlang** → _send a request to a PID_ → Cart process’s mailbox
- **Cart** → _read its own state_ → reply with the total`
  },
  {
    level: "Easy",
    prompt: "A payment request arrives while an earlier request is waiting for a bank reply. Compare an Atto actor with an Erlang process running a simple loop that finishes each request before receiving the next. When can the second request start?",
    correct: [
      "An ordinary Atto actor can start the second request if its concurrency limits allow it",
      "A serial Atto actor waits until the first handler finishes",
      "The Erlang process in this loop waits until it returns to the next receive"
    ],
    alternatives: [
      "A serial Atto actor can start the second request as soon as the first handler pauses",
      "Erlang automatically starts a new process for every message in the mailbox"
    ],
    hint: "The second request can arrive in the mailbox while the first is unfinished. What lets the recipient start processing it?",
    explanation: "Atto can give two active requests separate logical invocation stacks* in one ordinary actor. A serial actor keeps its single receive slot even while waiting. The Erlang loop shown here handles one request at a time. An Erlang developer could instead start another process to handle the bank request and return to the loop sooner." + invocationNote,
    diagram: `- **Ordinary Atto actor** → _another receive slot available_ → second request may start
- **Serial Atto actor** → _first handler paused_ → second request stays queued
- **Erlang loop** → _finish the first request_ → receive the next request`
  },
  {
    level: "Intermediate",
    prompt: "Which choices distinguish Atto’s target from a typical Erlang runtime?",
    correct: ["Bounded mailboxes by default", "Compiler-managed guest reclamation"],
    alternatives: ["Message passing between actors", "Supervision of failed actors"],
    hint: "Which features do both actor models already share?",
    explanation: "Both models support messaging and supervision. Atto targets explicit mailbox limits and ownership-based reclamation, while Erlang normally uses unbounded mailboxes and garbage-collected process heaps.",
    diagram: `- **Atto** → _memory cleanup_ → ownership rules
- **Erlang** → _memory cleanup_ → garbage collection`
  },
  {
    level: "Easy",
    prompt: "An Atto channel called orders holds up to 10 orders. All 10 slots are full, and the channel never drops an order. What happens if Checkout tries to send an 11th order using send_async or try_send?",
    correct: [
      "With orders.send_async(order), Checkout’s task can pause until a receiver takes an order and frees a slot",
      "With orders.try_send(order), Checkout immediately gets a Full error and keeps the unsent order to retry later"
    ],
    alternatives: [
      "With orders.send_async(order), the channel grows to 11 slots so the send can finish immediately",
      "With orders.try_send(order), the runtime queues the order automatically for a later retry"
    ],
    hint: "If Checkout needs to do something else right away, which method lets it find out immediately whether the order was accepted?",
    explanation: "A full channel puts backpressure on the sender. With send_async, the sending task can wait for space while its worker thread runs other tasks. With try_send, the full channel rejects the order immediately. Checkout still owns that order and decides whether to retry. Neither method removes an existing order to make room.",
    marbles: {
      title: "Two ways to send when the channel is full",
      lanes: [
        ["Channel", "Full", "Slot free", ""],
        ["Wait", "Pause", "", "Send"],
        ["Try once", "Full error", "", ""]
      ]
    },
    diagram: `- **send_async** → _all 10 slots full_ → task can wait for space
- **try_send** → _all 10 slots full_ → Checkout gets Full and keeps the order`
  },
  {
    level: "Easy",
    prompt: "Two stores run in one operating-system process. Each store is a separate tenant* with its own TenantVM. Store A has a limit of four worker threads and can read only its own orders. A rush of orders arrives while Store B is quiet. What should OresVM, Atto’s trusted runtime, do to keep the stores isolated?",
    correct: [
      "Check which store is requesting a file and deny Store A access to Store B’s private orders",
      "Enforce Store A’s limit of four worker threads even when Store B’s thread-pool is idle",
      "Let the host stop Store A’s TenantVM without shutting down Store B’s TenantVM"
    ],
    alternatives: [
      "Lend Store B’s idle worker threads to Store A until the rush ends",
      "Let Store A choose its own memory limit because its actors have private heaps",
      "Choose which of Store A’s customers qualify for a rush-order discount"
    ],
    hint: "Suppose Store A asks for a fifth worker thread, tries to open Store B’s orders and offers a discount. Which decisions must the host be able to enforce even if Store A’s code misbehaves?",
    explanation: "OresVM enforces the host’s rules for each TenantVM. If Store A has a four-thread limit, a fifth thread request cannot take capacity from Store B’s thread-pool. The same separation applies to permissions and shutdown. Store A cannot read Store B’s private orders, and the host can stop A while B keeps running. Store A’s own application code decides who gets a discount.\\n\\n* A tenant is a customer or application with its own permissions and resource limits. Its TenantVM is the runtime environment where those rules apply.",
    diagram: `- **Store A** → _requests a fifth thread_ → four-thread limit enforced
- **Store A** → _asks for Store B’s orders_ → access denied
- **Host** → _stops TenantVM A_ → TenantVM B keeps running`,
    graphic: "tenant-process"
  },
  {
    level: "Easy",
    prompt: "What does copy! do to a record with an integer and a proven immutable string?",
    correct: ["Create a fresh record", "Copy the integer by value", "Allow reuse of the string"],
    alternatives: ["Reuse the original record as the result"],
    hint: "Which parts could change independently after copying?",
    explanation: "A fresh root lets the two records change independently. Sharing immutable text cannot introduce a second writer.",
    diagram: `- **Record** → _copy root_ → new record
- **Immutable text** → _reuse reference_ → same text`
  },
  {
    level: "Easy",
    prompt: "What does copy!! do when two fields point to the same owned mutable child and graph copying is supported?",
    correct: [
      "It makes a complete deep copy of the root object and every mutable object it owns, including nested objects at every depth",
      "It copies the shared child once and points both fields in the new object to that same new child",
      "Changing the copied child through either field leaves the original child unchanged"
    ],
    alternatives: [
      "It creates a separate child for each field in the copy",
      "It copies the child but keeps references to the child’s original mutable descendants"
    ],
    hint: "Follow both fields to the child, then follow the child to a mutable list it owns. Which objects should a change to the copied list affect?",
    explanation: "Suppose fields A and B point to one child that owns a list. The deep copy gets one new child with its own new list. Adding an item through the copy’s A field also makes it visible through the copy’s B field. The original list stays unchanged.",
    diagram: `- **Original fields A and B** → _both point to child X_ → original list
- **Copied fields A and B** → _both point to new child X′_ → new list with the same contents`
  },
  {
    level: "Easy",
    prompt: "A Car actor owns a list of planned stops. Its route planner and dashboard both need to read the list, and its navigation code sometimes adds a stop. Which borrows* of the same list does Atto allow at the same time?",
    correct: [
      "The route planner and dashboard can both hold read-only borrows of the list",
      "The navigation code can hold one mutable borrow while nobody else has access to the list"
    ],
    alternatives: [
      "The navigation code can add a stop while the dashboard still holds a read-only borrow of the list",
      "Two functions can each hold a mutable borrow of the entire list if they plan to edit different stops"
    ],
    hint: "The dashboard is halfway through reading the route. What could happen if another function inserted a stop at the front of the list?",
    explanation: "Two readers can share the list because neither can change it. To add a stop, the navigation code needs exclusive access. If the dashboard finishes first, the route planner’s borrow still prevents a write. Once both read-only borrows end, the code can take a mutable borrow and update the list. Atto checks for conflicting borrows even inside one actor.\n\n* A borrow gives temporary access to a value while its owner keeps ownership. Borrows overlap when one begins before another ends.",
    marbles: {
      title: "The write starts after both readers finish",
      lanes: [
        ["Planner", "Read", "Read", "End", ""],
        ["Dashboard", "Read", "End", "", ""],
        ["Navigation", "", "", "", "Add stop"]
      ]
    },
    diagram: `- **Two readers** → _borrow the same list_ → both can read
- **One reader still active** → _try to borrow for writing_ → conflict
- **Both reads finished** → _borrow for writing_ → add a stop`,
    example: `| List access | Other access | Result |
| --- | --- | --- |
| Read | Read | Allowed |
| Read | Write same list | Conflict |
| Write | Write same list | Conflict |
| Read ends | Then write | Allowed |
| Read | Edit deep copy | Allowed |`
  },
  {
    level: "Easy",
    prompt: "Counter is declared with define serial actor. Its Increment handler pauses while saving the count to a database. A GetCount message arrives in Counter’s mailbox. What happens while Increment is paused?",
    correct: [
      "GetCount stays in Counter’s mailbox until the Increment handler finishes",
      "The runtime can use the freed worker thread to run another actor’s code"
    ],
    alternatives: [
      "Counter starts handling GetCount on a second worker thread",
      "The worker thread must sit idle until the database replies"
    ],
    hint: "The database is still saving the count. Has Increment finished, or has it only stopped using the worker thread for now?",
    explanation: "A serial actor can have only one unfinished message handler. Pausing Increment frees the worker thread, but Counter is still handling Increment. When the database operation completes, the runtime resumes that same handler. Only after it finishes can Counter start the next DATA receive*.\n\n* A DATA receive is one call to a handler for an application message such as GetCount. The message can arrive in the mailbox before that call starts.",
    marbles: {
      title: "GetCount arrives while Increment is paused",
      lanes: [
        ["Increment", "Pause", "Resume", "Finish", ""],
        ["GetCount", "Queued", "Wait", "Wait", "Start"]
      ]
    },
    diagram: `- **Increment pauses** → _release the worker thread_ → another actor can run
- **GetCount arrives** → _Increment is unfinished_ → GetCount stays queued
- **Increment finishes** → _Counter is ready_ → GetCount can start`,
    figure: "actor"
  },
  {
    level: "Easy",
    prompt: "An ordinary (non-serial) Atto actor can have up to five message handlers in progress. Under the proposed PoolSize policy, its private thread-pool has two worker threads. How many handlers can execute in parallel*, and what changes if the actor is declared serial?",
    correct: [
      "The ordinary actor can have five handlers in progress, but at most two can execute instructions at the same instant",
      "If the thread-pool grows to eight worker threads, the ordinary actor’s five-handler limit still caps parallel message processing at five",
      "A serial actor can have only one message handler in progress, even when that handler is paused waiting for a reply"
    ],
    alternatives: [
      "A paused handler frees both its worker thread and its place among the five handlers in progress",
      "A serial actor can start a second message handler whenever another worker thread is idle",
      "The ordinary actor can borrow idle threads from the main control thread-pool to run all five handlers in parallel"
    ],
    hint: "Three handlers are waiting for network replies while two run on separate CPU cores. How many have started but haven’t finished? How many are executing instructions right now?",
    explanation: "Concurrency counts overlapping work. A handler that pauses for I/O frees its worker thread but still counts toward the actor’s limit on unfinished messages. For an ordinary actor, parallel execution is capped by the smaller of its receive limit and the number of eligible worker threads in its own thread-pool. Available CPU cores, ready work and runtime budgets can reduce that further. A serial actor must finish the current message before starting another, regardless of thread-pool size.\n\n* Parallel execution means two or more handlers execute instructions at the same instant on different CPU cores. One worker thread can switch between several unfinished handlers, but it can execute only one at a time.",
    marbles: {
      title: "Five unfinished messages on two threads",
      lanes: [
        ["Thread 1", "Run A", "Run C", "Run E"],
        ["Thread 2", "Run B", "Run D", "Run D"],
        ["Paused", "", "A, B", "A, B, C"]
      ]
    },
    diagram: `- **Ordinary actor** → _three paused and two executing_ → five in progress, two in parallel
- **Larger thread-pool** → _eight threads but five receive slots_ → at most five in parallel
- **Serial actor** → _one handler paused_ → one in progress, none executing`,
    example: `| Work | Thread-pool | What runs there? |
| --- | --- | --- |
| Main scheduler | Control thread-pool | Runtime coordination and supervision |
| Shared actors | VM-wide shared thread-pool | Work from trusted shared actors |
| Isolated actor | Private thread-pool per actor | Only that actor’s work |
| Untrusted actors | Separate thread-pool per tenant | Work from that tenant’s actors |`
  },
  {
    level: "Easy",
    prompt: "A function declared with suspends fnc checks a cache before fetching data over the network. Which behaviors does this declaration allow?",
    correct: [
      "On a cache hit, it may return the value immediately without suspending",
      "On a cache miss, it may suspend while waiting for a network reply"
    ],
    alternatives: ["It must yield at least once", "It must return a pending task even on a cache hit"],
    hint: "When is the value already available, and when might the function have to wait?",
    explanation: "The suspends fnc declaration tells callers that a call may pause. The same function can return immediately for a cached item and pause on the next call while it fetches a different item.",
    marbles: {
      title: "Two calls to the same function",
      lanes: [
        ["Cache hit", "Look up", "Return", "", ""],
        ["Cache miss", "Look up", "Wait", "Reply", "Return"]
      ]
    },
    diagram: `- **Cache hit** → _value ready_ → return now
- **Cache miss** → _pending I/O_ → may suspend`
  },
  {
    level: "Easy",
    prompt: "An Atto store creates a Cart actor for each shopper. Each Cart actor keeps its list of items in its own private heap. How does that help the compiler and runtime manage memory?",
    correct: [
      "The compiler can check for conflicting writes to one cart’s list without searching other actors’ heaps for references to that list",
      "Once a Cart actor has safely stopped and cleanup is complete, the runtime can release its whole heap while other carts keep running"
    ],
    alternatives: [
      "The runtime can clear the entire Cart heap after each message because the handler has finished",
      "Two handlers in the same Cart actor can safely update the same list at the same time without coordinating their writes"
    ],
    hint: "After Cart handles AddItem, what needs to survive until the next message? Which handlers can still change that list?",
    explanation: "A private heap keeps other actors from changing Cart’s list directly. The compiler still has to check for conflicting access inside Cart, where two handlers might try to update the same list. The list must survive between messages so the shopper can keep adding items. Once Cart shuts down safely, the runtime can release its heap without waiting for other shoppers to finish.",
    diagram: `- **AddItem finishes** → _keep the cart alive_ → items remain for the next message
- **Two handlers in one cart** → _both update the list_ → writes need coordination
- **One cart shuts down** → _finish cleanup_ → release only that cart’s heap`
  },
  {
    level: "Easy",
    prompt: "An Atto store runs a separate Cart actor for each shopper. Mia’s Cart actor has three items. Which operation saves a recovery point for Mia’s Cart actor alone and lets that same actor continue handling messages?",
    correct: ["checkpoint!"],
    alternatives: ["migrate!", "fork!"],
    hint: "Mia adds a fourth item later. How could the store keep a snapshot of her three-item cart without starting a second Cart actor?",
    explanation: "Here, checkpoint! targets one actor. It records Mia’s three-item cart for recovery. Her live Cart actor can then accept a fourth item without changing that snapshot. Other shoppers’ carts are outside this checkpoint. A coordinated recovery point for several actors would require saving their states together. By contrast, migrate! moves the actor and fork! creates an independent branch.",
    marbles: {
      title: "Only Mia’s cart gets a recovery point",
      lanes: [
        ["Mia’s cart", "3 items", "Save", "4 items"],
        ["Snapshot", "", "3 items", "3 items"],
        ["Jo’s cart", "1 item", "2 items", "2 items"]
      ]
    },
    diagram: `- **Mia’s Cart actor** → _save its state_ → three items recorded
- **Jo’s Cart actor** → _continue shopping_ → outside Mia’s snapshot`
  },
  {
    level: "Easy",
    prompt: "A shopping cart actor runs on Host A under the actor ID Cart-42. Host A needs maintenance. What must migrate! do to move the cart to Host B?",
    correct: [
      "Transfer the cart’s state so Host B can recover the items and quantities",
      "Give Host B authority to process updates for Cart-42",
      "Reject attempts by Host A to change the cart after the handoff"
    ],
    alternatives: ["Assign the cart a new actor ID on Host B, such as Cart-99, so callers must switch to that ID to update the cart"],
    hint: "The checkout actor knows the cart as Cart-42. What should it need to know about the move?",
    explanation: "Cart-42 identifies the actor. Host A and Host B are places it can run. After migration, checkout still addresses Cart-42, and only Host B can update it. Cart-99 would identify a different actor, even if it started with exactly the same items.",
    marbles: {
      title: "Cart-42 changes hosts once",
      lanes: [
        ["Host A", "Update", "Stop", "", ""],
        ["Host B", "", "", "Take over", "Update"]
      ]
    },
    diagram: `- **Before the move** → _update Cart-42_ → Host A handles it
- **After the move** → _update Cart-42_ → Host B handles it
- **Old host** → _tries to write after handoff_ → update rejected`
  },
  {
    level: "Intermediate",
    prompt: "An actor restarts. A reply for its previous incarnation* (generation 7) arrives after generation 8 starts. Which check prevents delivery to the replacement?",
    correct: ["Compare the reply’s generation number with the actor’s current generation number"],
    alternatives: ["Compare the actor’s logical name", "Compare the sender’s current thread"],
    hint: "Which identifier changes on restart?",
    explanation: "The actor can keep its name after a restart. The runtime rejects the old reply because generation 7 does not match generation 8.\n\n* An incarnation is one running instance of an actor, from startup until it stops. Restarting the actor creates a new incarnation with a new generation number.",
    marbles: {
      title: "A late reply after a restart",
      lanes: [
        ["Actor", "Gen 7", "Restart", "Gen 8"],
        ["Reply", "Sent", "", "Rejected"]
      ]
    },
    diagram: `- **Reply** → _generation 7_ → stale
- **Live actor** → _generation 8_ → reject old reply`
  },
  {
    level: "Easy",
    prompt: "Two stores run in one operating-system process. Each store may read only its own orders. How can Atto keep their permissions separate?",
    correct: ["Two TenantVMs under one OresVM"],
    alternatives: ["Two actors using one tenant grant set", "Two thread-pools using one tenant identity"],
    hint: "When a store asks to read an orders file, which identity should the host check?",
    explanation: "One OresVM runs both stores in the same operating-system process. Each store gets its own TenantVM, which identifies the tenant and its permissions. When either store asks to read Store A’s orders, the host checks the requesting tenant’s permissions.",
    diagram: `- **Store A** → _read A’s orders_ → allowed
- **Store B** → _read A’s orders_ → denied`,
    graphic: "tenant-process"
  },
  {
    level: "Easy",
    prompt: "A cart actor can handle AddItem and RemoveItem messages. The shopper decides what to do after the app starts. How can Atto compile the app ahead of time (full AOT) without knowing which message will arrive first?",
    correct: [
      "The compiler builds both handlers before the app starts",
      "When a message arrives, the runtime uses its type to choose which compiled handler to run"
    ],
    alternatives: [
      "The compiler predicts which message will arrive first and builds only that handler",
      "The runtime compiles each handler the first time a shopper needs it",
      "The runtime interprets the source code for any handler the compiler skipped"
    ],
    hint: "What does the compiler know about the cart before the first shopper opens the app?",
    explanation: "Ahead of time describes when code is compiled. The order of messages can still vary. Even if a thousand shoppers only add items, the first shopper to remove one runs the already compiled RemoveItem handler. If Atto cannot compile a reachable handler in full AOT mode, the build must fail.",
    diagram: `- **Build** → _compile both handlers_ → AddItem and RemoveItem ready
- **Shopper adds an item** → _deliver AddItem_ → run compiled AddItem handler
- **First removal** → _deliver RemoveItem_ → run compiled RemoveItem handler`
  },
  {
    level: "Intermediate",
    prompt: "Which units can a compiler use to limit rechecking after a local edit?",
    correct: ["A package with tracked dependencies", "A namespace with a known interface", "An actor with a typed protocol"],
    alternatives: ["A group of handlers that happened to run on one thread in a test"],
    hint: "Which boundaries exist when the compiler runs?",
    explanation: "The compiler needs a record of what consumers rely on. Scheduler placement says nothing about those dependencies.",
    diagram: `- **Source edit** → _check interface_ → changed dependencies
- **Stable interface** → _validate cache_ → reuse eligible work`
  },
  {
    level: "Advanced",
    prompt: "In the ML proposal, which roles describe a calculation’s values and mathematical dependencies?",
    correct: ["Tensors hold the numeric values", "A graph records dependencies between operations"],
    alternatives: ["A device mesh specifies the mathematical order of operations", "An actor’s mailbox order defines tensor dependencies"],
    hint: "Separate what to compute from who coordinates it.",
    explanation: "A graph captures mathematical dependencies. Actors coordinate execution and kernels perform the arithmetic.",
    diagram: `- **Tensors** → _graph operation_ → kernel inputs
- **Actor** → _schedule kernel_ → numeric result`
  },
  {
    level: "Easy",
    prompt: "You want to compile an Atto program now and run it later. Which CLI command builds the program without launching it?",
    correct: ["atto build"],
    alternatives: ["atto run", "atto format"],
    hint: "Which command stops after producing a compiled program?",
    explanation: "Use atto build to create the compiled output. On supported backends, the CLI invokes attoc to compile the source. The atto run command also launches the program, while atto format changes the layout of the source code.",
    diagram: `- **Source code** → _compile for later_ → atto build
- **Source code** → _compile and launch_ → atto run
- **Source code** → _update code layout_ → atto format`,
    example: `| Step | Tool | Job |
| --- | --- | --- |
| 1 | atto build | Coordinate build |
| 2 | attoc where supported | Compile source |
| 3 | Output | Artifact ready to run |`
  },
  {
    level: "Intermediate",
    prompt: "You change how an Atto pricing actor calculates a discount. How should incremental compilation decide what to rebuild?",
    correct: [
      "Recheck the changed code and reuse cached work whose inputs and dependencies still match.",
      "A caller that only uses the unchanged public interface may keep its compiled code.",
      "If a caller inlined the old formula, rebuild that caller even if the function signature stayed the same.",
      "Changing a message type, borrow rule or suspension effect can require rechecking callers in other packages."
    ],
    alternatives: [
      "A separate actor heap proves callers never need rechecking when the message protocol changes.",
      "Changing one file always forces every namespace in the package to rebuild."
    ],
    hint: "If the old 5% discount was copied into a caller’s machine code, would rebuilding only the pricing actor fix it?",
    explanation: "Suppose the discount changes from 5% to 10%. A caller that invokes the pricing code can often reuse its own compiled instructions, although the final app may need relinking. A caller that embedded 5% must replace it.\n\nAtto’s design tracks dependencies across files, namespaces and packages. A validated actor message boundary can narrow the work further. The compiler compares the facts each dependent used, including public types, binary layout, effects, ownership and proof assumptions. Reuse stops wherever a relevant fact changed.",
    diagram: `- **Caller uses public interface** → _check unchanged dependencies_ → may reuse compiled code
- **Caller inlined 5%** → _change discount to 10%_ → rebuild caller`,
    example: `| Edit | Dependent | Action |
| --- | --- | --- |
| Formula | Calls only | May reuse |
| Formula | Inlined it | Rebuild |
| Message type | Sender | Recheck |`
  },
  {
    level: "Intermediate",
    prompt: "A record contains a mutable buffer. Which choices avoid creating two writers when copying the record?",
    correct: ["Deep-copy the owned buffer", "Verify read-only sharing across all aliases"],
    alternatives: ["Copy the buffer reference into a new writable field", "Mark only the new binding read-only"],
    hint: "Can an older reference still change the bytes?",
    explanation: "A shallow root copy can leave two paths to the same storage. Either separate that storage or prove that all paths are read-only.",
    diagram: `- **Shared buffer** → _freeze every alias_ → readers only
- **Detached buffer** → _duplicate bytes_ → independent writer`
  },
  {
    level: "Easy",
    prompt: "On a backend that uses attoc, what does atto run do when you run a program from source?",
    correct: ["Use the attoc compiler to build the program from source", "Launch the compiled program after the build succeeds"],
    alternatives: ["Start an interactive source interpreter", "Attach the proposed debugger by default"],
    hint: "If attoc reports a compilation error, can atto run launch the new program?",
    explanation: "The atto driver coordinates both steps. The attoc compiler turns the source into a runnable program. If compilation succeeds, atto run launches that program.",
    diagram: `- **Source code** → _compile with attoc_ → compiled program
- **Successful build** → _launch the program_ → running program`
  },
  {
    level: "Intermediate",
    prompt: "Which compiler project targets small actor-free CLI tools and serverless functions using Cranelift AOT?",
    correct: ["atto-source.mini"],
    alternatives: ["atto-source.llvm", "atto-source.java"],
    hint: "Look for the profile that omits the actor runtime.",
    explanation: "The mini project narrows the runtime requirements for short-lived tools. The other projects target LLVM and the JVM.",
    diagram: `- **Small CLI** → _actor-free profile_ → atto-source.mini
- **Mini compiler** → _Cranelift AOT_ → native artifact`
  },
  {
    level: "Easy",
    prompt: "An Atto auction app gives each live auction its own actor. Bidders send messages to that actor’s mailbox. Which jobs are stateful* because they need information from earlier messages?",
    correct: [
      "Decide whether a new $45 bid beats the highest bid received so far",
      "When the auction closes, notify the bidder who placed the winning bid"
    ],
    alternatives: [
      "Convert a bid of 4,500 cents to dollars",
      "Check whether the bid amount in the current message is positive"
    ],
    hint: "Imagine two auctions both receive a $45 bid. Could one accept it and the other reject it? Would converting $45 to cents ever depend on earlier bids?",
    explanation: "Each auction has a stable actor identity, so bids for the same auction reach the same mailbox. The actor remembers the highest bid and who made it. After Mia bids $50, Pat’s $45 bid loses. In a different auction with a high bid of $40, Pat would take the lead. A stateless function can convert either bid to cents using just its input.\n\n* Stateful work depends on information kept between requests. Stateless work needs only the inputs supplied for the current request.",
    marbles: {
      title: "Who leads after each bid?",
      lanes: [
        ["New bid", "Jo $40", "Mia $50", "Pat $45"],
        ["Leader", "Jo", "Mia", "Mia"],
        ["High bid", "$40", "$50", "$50"]
      ]
    },
    diagram: `- **Stateful** → _compare $45 with the current high bid_ → result depends on earlier bids
- **Stateless** → _convert 4,500 cents to dollars_ → always $45`
  },
  {
    level: "Advanced",
    prompt: "Which question does single-thread affinity answer independently of serial receive admission?",
    correct: ["Which thread may resume a handler?"],
    alternatives: ["How many receives may remain live?", "How many messages fit in the queue?"],
    hint: "Imagine the same handler resuming on a different worker thread.",
    explanation: "A one-at-a-time rule limits overlap. It leaves thread identity unspecified unless placement is constrained too.",
    diagram: `- **Serial gate** → _count live receives_ → one
- **Affinity** → _constrain placement_ → specific thread`,
    figure: "actor"
  },
  {
    level: "Intermediate",
    prompt: "Acme and Globex run the same Atto app in one OresVM process. What does a TenantVM keep separate for each customer, and what can they share?",
    correct: [
      "Each TenantVM groups one customer’s actors, permissions and resource limits.",
      "Both customers can use the same read-only program code while keeping their data private.",
      "Restarting Acme creates a new generation. Handles from the old generation cannot control the new one.",
      "Running untrusted code requires a validated sandbox that meets the tenant’s policy."
    ],
    alternatives: [
      "Each actor needs its own TenantVM, even when several actors serve the same customer.",
      "Because both tenants run the same code, a file grant issued to Acme also lets Globex open that file."
    ],
    hint: "Both customers click “Export invoices”. Which part can be identical, and which customer’s files should each export contain?",
    explanation: "A TenantVM is the boundary OresVM manages for one tenant. It can contain many actors. Each actor has its own private heap. The tenant boundary also controls which resources those actors may use.\n\nSuppose both customers run the same report generator. They can share its compiled instructions, but Acme’s permission to read invoices stays with Acme. The host checks the tenant’s identity, current generation and host-issued authority. Knowing the name “Acme” is insufficient.\n\nA TenantVM can live inside a shared process. The isolation profile determines which safeguards the host must enforce.",
    diagram: `- **Acme** → _request Acme invoices_ → check Acme’s grants
- **Globex** → _run same report code_ → check Globex’s grants`,
    example: `- One process · OresVM
  - Shared by both tenants
    - Read-only report code
  - Acme TenantVM · generation 7
    - Acme actors and private heaps
    - Acme invoices · read access
  - Globex TenantVM · generation 4
    - Globex actors and private heaps
    - Globex invoices · read access`,
    treeLabel: "TenantVMs in one process"
  },
  {
    level: "Intermediate",
    prompt: "Which techniques are common to Rust and Atto’s target design?",
    correct: ["Static ownership checks", "Borrow analysis", "Ahead-of-time native compilation"],
    alternatives: ["A mandatory private heap for each actor"],
    hint: "Which techniques work even in a program without actors?",
    explanation: "Both can check ownership before execution. Atto adds an actor memory model that Rust does not impose on programs.",
    diagram: `- **Rust** → _borrow checks_ → controlled access
- **Atto** → _actor boundary_ → additional isolation`
  },
  {
    level: "Advanced",
    prompt: "What does rebind allow for parameter p in the borrow-default profile?",
    correct: ["Use set p <- bob; in the function body", "Change which value the local parameter denotes"],
    alternatives: ["Replace the caller’s variable", "Acquire write access to the original object"],
    hint: "Draw separate boxes for the caller’s name and the parameter.",
    explanation: "The modifier permits local reassignment. Mutating an object or writing through to a caller would require separate authority.",
    diagram: `- **Caller** → _before and after_ → original value
- **Local p** → _after reassignment_ → bob`,
    figure: "rebind"
  },
  {
    level: "Advanced",
    prompt: "Which properties do Rust’s Send and Sync describe?",
    correct: ["Send permits transferring a value across threads", "Sync permits sharing a reference across threads"],
    alternatives: ["Send specifies a wire encoding", "Sync grants access to an actor heap"],
    hint: "Compare moving a value with lending a shared reference.",
    explanation: "These traits concern thread safety. Actor messaging also needs an admissible message and a delivery contract.",
    diagram: `- **Owned value** → _cross a thread boundary_ → Send
- **Shared reference** → _cross a thread boundary_ → Sync`
  },
  {
    level: "Advanced",
    prompt: "Which design choices could reduce compiler work after editing one actor?",
    correct: ["Analyze private loans locally", "Reuse callers when their dependencies remain valid"],
    alternatives: ["Repeat whole-program ownership analysis for each actor", "Invalidate all callers after any private edit"],
    hint: "Where could the compiler stop following dependencies?",
    explanation: "Narrower dependencies could save work. A speed comparison with Rust still needs matched benchmarks.",
    diagram: `- **Private edit** → _local analysis_ → new actor code
- **Stable API** → _validate callers_ → possible reuse`
  },
  {
    level: "Easy",
    prompt: "Which cleanup mechanisms fit the zero-GC goal for guest objects?",
    correct: [
      "Compiler-inserted cleanup at ownership boundaries",
      "Bulk release of a retired actor heap",
      "Reusing a message’s scratch space after all its temporary values are safely cleaned up"
    ],
    alternatives: [
      "Periodic tracing of all reachable guest objects",
      "Scanning an actor’s heap for unreachable objects only when its mailbox is empty"
    ],
    hint: "How could an actor process thousands of messages without keeping every temporary buffer until it stops?",
    explanation: "An actor can reuse the same scratch space for each message once cleanup is complete and no references to the temporary values remain. The actor can keep running. Scanning for unreachable objects still counts as garbage collection, even if the scan runs only while the actor is idle.",
    diagram: `- **Local owner** → _end of lifetime_ → compiler-inserted cleanup
- **Message handler** → _finish with temporary values_ → reuse scratch space
- **Actor heap** → _safe retirement_ → bulk release`
  },
  {
    level: "Intermediate",
    prompt: "An actor starts a child task. Which component can the operating system schedule directly?",
    correct: ["A carrier thread"],
    alternatives: ["The logical actor identity", "The task’s saved continuation"],
    hint: "Which resource can run several tasks in succession?",
    explanation: "An actor provides identity and state. A task represents work that a worker thread executes.",
    diagram: `- **Actor** → _admits request_ → logical work
- **Task** → _scheduled on_ → carrier thread`
  },
  {
    level: "Advanced",
    prompt: "A function holds a mutex guard and calls a helper. Why does the helper’s suspension effect matter?",
    correct: ["The compiler must check whether the guard could remain live across a pause"],
    alternatives: ["A suspension transfers the guard to the next waiting task", "A pause automatically releases any live guard"],
    hint: "What remains held while execution is paused?",
    explanation: "A paused owner could prevent other work from acquiring the lock. A visible effect lets the compiler catch that risk.",
    diagram: `- **Live guard** → _possible pause_ → unsafe wait
- **Released guard** → _possible pause_ → no held lock`
  },
  {
    level: "Advanced",
    prompt: "Which callback guarantees help a compiler account for a captured handle that can only be consumed once?",
    correct: ["A bound on the number of calls", "A rule for cleanup if the callback never runs"],
    alternatives: ["A guarantee that every call uses the same worker thread", "A guarantee that calls never overlap"],
    hint: "Trace the handle if the callback runs twice or never.",
    explanation: "Even sequential calls could consume the same handle twice. If cancellation prevents the call, someone must still release the handle.",
    diagram: `- **No call** → _cancel closure_ → release capture
- **One call** → _consume handle_ → no second use`
  },
  {
    level: "Intermediate",
    prompt: "Which checks matter before replacing a live actor implementation?",
    correct: ["Can the new code read or migrate existing state?", "Can queued messages still be handled?", "Can old invocations finish safely?"],
    alternatives: ["Will handlers keep their exact instruction addresses after every old reference retires?"],
    hint: "What survives the change of code?",
    explanation: "Hot replacement can preserve service continuity only if active work, stored values and pending mail have defined outcomes.",
    diagram: `- **Old work** → _drain_ → safe switch point
- **Existing state** → _validate schema_ → keep or migrate`
  },
  {
    level: "Intermediate",
    prompt: "Which services could run as supervised infrastructure actors inside an Atto web application?",
    correct: ["An HTTP ingress actor", "A database synchronization actor"],
    alternatives: ["The operating system’s TCP stack", "An independently hosted database server"],
    hint: "Which services can the application runtime supervise directly?",
    explanation: "Ingress and synchronization can expose message interfaces and lifecycle policies inside the process. External dependencies retain their own management.",
    diagram: `- **Runtime** → _application branch_ → room service
- **Runtime** → _infrastructure branch_ → HTTP ingress`
  },
  {
    level: "Intermediate",
    prompt: "A compiler and its editor extension share a protocol. Which needs favor keeping them in separate repositories?",
    correct: ["They have different release schedules", "Their maintainers need different write permissions"],
    alternatives: ["All changes require one atomic commit spanning both projects"],
    hint: "Where would independent versioning save coordination?",
    explanation: "Separate repositories allow independent releases and access policies. Coupled edits then require coordination.",
    diagram: `- **Compiler** → _release cycle_ → compiler version
- **Editor** → _release cycle_ → extension version`,
    example: `| Project | Release schedule | Who can publish? |
| --- | --- | --- |
| Compiler | Quarterly | Compiler team |
| Editor extension | Weekly | Editor team |`
  },
  {
    level: "Intermediate",
    prompt: "A protocol change spans three repositories. Which costs arise from the split?",
    correct: ["Coordinating compatible versions", "Sequencing dependent reviews and releases"],
    alternatives: ["Choosing a field type for the protocol", "Defining the meaning of a message"],
    hint: "Which work would remain even in a single repository?",
    explanation: "Message design is needed either way. Separate histories add work to keep dependent releases aligned.",
    diagram: `- **Protocol change** → _publish version_ → update consumers
- **Consumer changes** → _coordinate rollout_ → compatible versions`
  },
  {
    level: "Intermediate",
    prompt: "Which pairs are good candidates for sharing one repository?",
    correct: ["A compiler and helpers changed in lockstep", "SDK modules released and reviewed together"],
    alternatives: ["A public SDK and a deployment project with restricted access", "Independent tools that share only a programming language"],
    hint: "Would one atomic change benefit both teams?",
    explanation: "Frequent joint changes favor consolidation when ownership and access rules also align.",
    diagram: `- **Shared release** → _one change_ → one review cycle
- **Different access** → _shared history_ → permission conflict`
  },
  {
    level: "Easy",
    prompt: "What does PL abbreviate in the project name AttoPL?",
    correct: ["Programming language"],
    alternatives: ["Platform library", "Protocol layer"],
    hint: "Does the name refer to syntax, a dependency or a network component?",
    explanation: "The abbreviation identifies the language itself. Its libraries and runtime are separate parts of the ecosystem.",
    diagram: `- **Atto** → _source syntax_ → programs
- **PL** → _expanded name_ → programming language`
  },
  {
    level: "Advanced",
    prompt: "A compiler checks a typed message between actors with private heaps. Which facts can simplify analysis?",
    correct: ["The protocol constrains what crosses the boundary", "Private mutable references stay local"],
    alternatives: ["The receiver’s queue will stay short", "The receiver will run before the sender resumes"],
    hint: "Which facts concern types rather than timing?",
    explanation: "Typed boundaries narrow the data and references to inspect. Timing and queue depth still depend on workload.",
    diagram: `- **Sender** → _typed message_ → known payload
- **Private heap** → _local references_ → smaller alias set`
  },
  {
    level: "Advanced",
    prompt: "Which dependencies must an actor-level build and upgrade system track?",
    correct: ["Message schemas", "State layout needed for replacement", "Assumptions used by callers and proofs"],
    alternatives: ["Which compiler thread handled the previous build"],
    hint: "What could make yesterday’s compiled client unsafe today?",
    explanation: "Separate compilation depends on explicit contracts. A private edit can still invalidate inlined code or migration assumptions.",
    diagram: `- **Protocol change** → _check clients_ → rebuild if affected
- **State change** → _check migration_ → safe replacement`
  },
  {
    level: "Advanced",
    prompt: "Which measurements test whether actor isolation reduces incremental build work?",
    correct: ["Actors rechecked after a private edit", "Valid proof results reused", "Rebuild latency across repeated edits"],
    alternatives: ["Peak messages per second in the running service"],
    hint: "Choose observations made between editing and finishing the build.",
    explanation: "Measure work and elapsed time on comparable changes. Runtime throughput answers a different question.",
    diagram: `- **Private edit** → _count dependents_ → recheck scope
- **Repeated builds** → _time each run_ → latency distribution`
  },
  {
    level: "Intermediate",
    prompt: "How do packages, namespaces, files and modules fit together in an Atto app? Use the shop example in the hint.",
    correct: [
      "shop/.atto.toml makes shop the root of an application package. That package can contain several namespaces.",
      "Both invoice.atto and tax.atto join the billing namespace by declaring use namespace billing; in the same package.",
      "The billing namespace contains the Invoices and Taxes modules declared in its files. Each module can group related functions and types.",
      "Without a namespace header, notes.atto has its own file-local scope, even beside the billing files."
    ],
    alternatives: [
      "Moving tax.atto into a subfolder automatically changes its explicit billing namespace, even if it stays in the shop package.",
      "A library with its own manifest can join the app’s billing namespace by using the same namespace name."
    ],
    hint: "Compare the first line of each file. Which files explicitly choose the same namespace?",
    explanation: "Start with the manifest. The shop package owns its namespaces. A nested manifest starts another package, so a namespace named billing in that package is separate.\n\nA namespace groups declarations from the files that join it. Here, invoice.atto contributes the Invoices module and tax.atto contributes Taxes. A file stores source code. A module is a named group of declarations inside that code. Its name need not match the filename.\n\nIn the v3 design, a file without a namespace header stays local. To join the package’s shared root namespace, write use default namespace; explicitly.",
    diagram: `- **invoice.atto and tax.atto** → _declare billing_ → share a namespace
- **Nested manifest** → _start another package_ → separate namespace identity`,
    example: `- shop · application package
  - billing · shared namespace
    - invoice.atto
      - Invoices module
    - tax.atto
      - Taxes module
  - File-local namespace
    - notes.atto`,
    treeLabel: "Shop package structure"
  },
  {
    level: "Intermediate",
    prompt: "Which descriptions correctly locate modules in Rust and Atto?",
    correct: ["Rust modules form a crate-rooted tree", "Atto modules sit within package-owned namespaces"],
    alternatives: ["Each Rust module defines a separate Cargo package", "An Atto namespace can merge modules across package roots"],
    hint: "Where does a module sit in each hierarchy?",
    explanation: "A Cargo package may contain multiple crates. Atto v3 organizes names within a package independently of runtime actors.",
    diagram: `- **Rust package** → _crate_ → module tree
- **Atto package** → _namespace_ → module`
  },
  {
    level: "Intermediate",
    prompt: "Which v3 manifest belongs in a folder meant to be imported as an SDK?",
    correct: [".atto.pkg.toml"],
    alternatives: [".atto.toml", ".atto.cli.toml"],
    hint: "Does a consumer import this package or start its entry point?",
    explanation: "Only library packages are importable. An app uses .atto.toml and a command uses .atto.cli.toml.",
    diagram: `- **SDK** → _importable library_ → .atto.pkg.toml
- **Command** → _CLI entry_ → .atto.cli.toml`
  },
  {
    level: "Intermediate",
    prompt: "Suppose OresVM worker threads frequently read a shared routing table and updates are rare. How would Left-Right compare with a mutex or a reader-writer lock here?",
    correct: [
      "A single mutex around each lookup lets only one worker thread use the table at a time.",
      "A reader-writer lock allows parallel lookups, but an update needs exclusive access.",
      "With Left-Right, worker threads read the published table while one writer updates the other copy.",
      "After switching readers to the new copy, the writer must let earlier readers finish before modifying the old copy."
    ],
    alternatives: [
      "Left-Right lets a worker thread bypass actor state checks and read another actor’s private heap.",
      "The writer can update both copies immediately because lookups are read-only."
    ],
    hint: "A worker thread is still looking up a route when the writer publishes a replacement. Which table is safe to change?",
    explanation: "Imagine a route moves from host A to host B. With Left-Right, a writer edits the inactive table and publishes it. New lookups see B. A worker thread already reading the old table can finish seeing A. The writer waits for those readers to leave before bringing the old table up to date.\n\nThat can keep lookups moving during updates, at the cost of two copies and extra writer work. This is an illustrative use for a shared host snapshot. Atto’s actor state and delivery permissions still need their own checks.",
    diagram: `- **New lookup** → _read published table_ → new route
- **Existing lookup** → _finish reading old table_ → writer can then update old copy`,
    example: `| Stage | Left | Right |
| --- | --- | --- |
| Prepare | Readers see A | Write B |
| Publish | Old readers | New readers |
| Catch up | Update to B | Readers see B |`
  },
  {
    level: "Intermediate",
    prompt: "You start an Atto actor named JobRunner with three groups of spawn options. What do schedule, resources and init control, and when can the actor handle its first message?",
    correct: [
      "schedule requests how the actor runs. A parallelism limit of 2 allows up to two threads at once if policy permits.",
      "resources requests capacity. A mailbox capacity of 100 means up to 100 queued messages.",
      "init supplies startup values that must match the fields the actor declares.",
      "The actor must finish initialization successfully before handling ordinary messages."
    ],
    alternatives: [
      "If the host allows only 50 queued messages, it silently reduces the request from 100 to 50.",
      "await spawn waits until the actor finishes its entire job and shuts down."
    ],
    hint: "Assume JobRunner declares a required seed. If its mailbox limit is 50, should this request succeed?",
    explanation: "Read the hint as three requests. How much work may run at once? How much space does the actor need? What data does it need to start?\n\nIn the proposal, each group appears at most once. The caller evaluates options once in source order. Unknown keys, missing required fields and requests above policy limits fail instead of changing the request silently.\n\nDuring initialization the actor can read its typed startup data once with self.take_init(). Success makes the actor ready and lets await spawn return. If startup fails or is cancelled first, the runtime releases reservations exactly once and never publishes a half-ready actor.",
    diagram: `- **Requested mailbox size** → _compare with host limit_ → reject if too large
- **Startup data** → _validate and initialize_ → ready for first message`,
    example: `| Group | Example | Meaning |
| --- | --- | --- |
| schedule | 2 | Thread limit |
| resources | 100 | Queue slots |
| init | 42 | Starting seed |`
  },
  {
    level: "Advanced",
    prompt: "Which declarations select an execution trust domain in the proposal?",
    correct: ["shared", "isolated", "untrusted"],
    alternatives: ["serial"],
    hint: "Does the word limit overlap or specify where code may run?",
    explanation: "Each actor has one execution domain. Serial execution is a separate concurrency constraint.",
    diagram: `- **Execution class** → _placement_ → thread-pool or sandbox
- **Serial** → _admission_ → one live receive`
  },
  {
    level: "Advanced",
    prompt: "Generation N has a suspended receive during an upgrade. Which actions fit the proposed switch?",
    correct: ["Stop admitting new work to N", "Drain existing frames on N", "Migrate changed state before publishing N+1"],
    alternatives: ["Resume the suspended frame in N+1 code"],
    hint: "Which version understands the frame’s saved locals?",
    explanation: "Changing code beneath a saved frame can invalidate its layout. Incompatible queued mail needs an explicit failure for the sender.",
    diagram: `- **Old frames** → _finish on N_ → quiescence
- **State** → _validate or migrate_ → publish N+1`
  },
  {
    level: "Advanced",
    prompt: "In val b = copy! a, a child remains writable through an alias the compiler cannot freeze. What does the candidate copy contract require?",
    correct: ["Reject the shallow copy with E_COPY_SHALLOW_ALIAS"],
    alternatives: ["Silently switch to copy!!", "Freeze only the path through b"],
    hint: "Could a write through a still affect b?",
    explanation: "Read-only sharing must cover every alias. A deep copy changes object identity and cost, so the caller must request it.",
    diagram: `- **Mutable child** → _unverified alias_ → reject copy!
- **Detached copy** → _explicit alternative_ → copy!! if supported`
  },
  {
    level: "Advanced",
    prompt: "Which inputs support safe reuse of a generated semantic interface?",
    correct: ["Validated .attoi metadata", "Fingerprints of the dependencies actually used"],
    alternatives: ["Manual edits to the .attoh report", "A matching file name alone"],
    hint: "Which artifact can tools validate against resolved declarations?",
    explanation: "The report helps people inspect an API. Cache reuse needs canonical facts and matching dependencies.",
    diagram: `- **Resolved declarations** → _tool metadata_ → .attoi
- **Same declarations** → _reader report_ → .attoh`
  },
  {
    level: "Intermediate",
    prompt: "Orders is an Atto actor that supervises a child actor called Payment. Orders’ mailbox is full of new order messages when Payment panics. How should the Atto runtime handle the failure?",
    correct: [
      "Record what went wrong in a failure report with a size limit",
      "Notify Orders through the reserved CONTROL path* even though its ordinary mailbox is full",
      "Prevent the failed Payment instance from processing more requests"
    ],
    alternatives: [
      "Wait for a free slot in the order mailbox before reporting the failure",
      "Discard the oldest order to make room for the failure report"
    ],
    hint: "If customers keep placing orders, should those orders be able to prevent a supervisor from learning that Payment failed?",
    explanation: "Orders receives customer orders through its regular mailbox, also called the DATA queue. The runtime reserves separate capacity for supervision notices. That lets it report Payment’s failure without discarding an order or waiting for a mailbox slot. Orders can then apply its restart policy.\\n\\n* The CONTROL path carries trusted runtime notices such as a child actor’s failure. Ordinary application messages cannot use its reserved slots.",
    marbles: {
      title: "A failure notice gets through during overload",
      lanes: [
        ["Orders mailbox", "Full", "Full", "Full"],
        ["Payment", "Panic", "Stopped", ""],
        ["CONTROL", "", "Notify", "Orders acts"]
      ]
    },
    diagram: `- **New order** → _ordinary mailbox full_ → no room for another order
- **Payment panics** → _reserved CONTROL path_ → Orders receives the failure notice`
  },
  {
    level: "Intermediate",
    prompt: "A value is Sendable locally. What additional evidence matters before sending it to another machine?",
    correct: ["A supported serialization format", "Permission to cross the destination boundary"],
    alternatives: ["A matching pointer size on both hosts", "An agreement that both hosts use the same allocator"],
    hint: "Could another process reconstruct the value and lawfully receive it?",
    explanation: "Sendable addresses local transfer. Serializable addresses representation, and neither alone grants access to a remote tenant.",
    diagram: `- **Local message** → _transfer rules_ → Sendable
- **Remote message** → _encode and authorize_ → wire delivery`
  },
  {
    level: "Intermediate",
    prompt: "In package red-fox, which v3 choices keep names local to one file?",
    correct: ["Omit a namespace directive", "Write use file namespace;"],
    alternatives: ["Write use default namespace;", "Join a named shared namespace"],
    hint: "Does the package root include a file automatically?",
    explanation: "The explicit default directive selects the package-root namespace, spelling hyphens as underscores. Omitting the directive keeps names file-local.",
    diagram: `- **No directive** → _scope_ → file only
- **Default directive** → _package root_ → red_fox`
  },
  {
    level: "Intermediate",
    prompt: "Which mechanisms can reclaim guest resources without tracing the guest object graph?",
    correct: ["Cleanup on ownership exits", "Bulk retirement of private heaps", "A runtime ledger for outstanding handles"],
    alternatives: ["A periodic reachability scan from all guest roots"],
    hint: "Who accounts for a handle if its actor fails?",
    explanation: "Ownership covers ordinary exits. Retirement also needs a record of external resources that freeing heap bytes cannot close.",
    diagram: `- **Normal exit** → _owner cleanup_ → release value
- **Failed actor** → _ledger sweep_ → release handles`
  },
  {
    level: "Advanced",
    prompt: "Which exits should reach the proposed trusted actor retirement path?",
    correct: ["Clean stop", "Deadline cancellation", "Panic"],
    alternatives: ["A temporary pause awaiting I/O"],
    hint: "Can the actor still resume its work?",
    explanation: "A trusted reaper handles final cleanup even if the supervisor is unavailable. A suspended invocation still owns live state.",
    diagram: `- **Terminal exit** → _fence generation_ → retire resources
- **Pending I/O** → _save context_ → resume later`
  },
  {
    level: "Advanced",
    prompt: "Which observations justify rejecting a wait under the target deadlock rules?",
    correct: ["A proven serial self-request cycle", "A mandatory wait edge that closes a known cycle"],
    alternatives: ["A queue that is empty right now", "A slow request with an external producer"],
    hint: "Could an independent event still satisfy the wait?",
    explanation: "A mandatory cycle leaves no producer able to run. A delay or an empty queue alone cannot establish that condition.",
    diagram: `- **A needs B** → _B needs A_ → closed cycle
- **A awaits I/O** → _external producer_ → possible wake`
  },
  {
    level: "Advanced",
    prompt: "A retry loop has an exit that the scheduler may never select. What can you conclude?",
    correct: ["An execution can keep retrying without progress", "A progress proof must address scheduling assumptions"],
    alternatives: ["The exit proves every run terminates", "The loop is a closed trap with no exit"],
    hint: "Compare an available exit with an inevitable exit.",
    explanation: "An available exit rules out a closed trap here. To guarantee progress, show why indefinite retries are impossible under the stated fairness assumptions.",
    diagram: `- **Retry** → _retry again_ → possible livelock
- **Retry** → _take exit_ → progress`
  },
  {
    level: "Advanced",
    prompt: "Which facts should compiler phases establish before code generation under the correctness charter?",
    correct: ["Resolved names have stable identities", "Typed operations expose effects", "Ownership analysis records moves and cleanup"],
    alternatives: ["Parser recovery placeholders count as verified expressions"],
    hint: "What would a later phase need to trust about an earlier phase?",
    explanation: "Each stage supplies facts the next stage relies on. Unresolved recovery nodes cannot serve as valid operations.",
    diagram: `- **Resolution** → _bind names_ → stable identities
- **Ownership** → _track moves_ → cleanup obligations`
  },
  {
    level: "Advanced",
    prompt: "A solver times out while checking an array access. Which conclusions are justified?",
    correct: ["The property remains unproven", "Checked execution still needs its bounds check unless another proof applies"],
    alternatives: ["The timeout establishes an out-of-bounds access", "A required proof can be marked successful"],
    hint: "What evidence did the solver actually return?",
    explanation: "A timeout proves neither safety nor a violation. A policy requiring proof cannot accept that result as success.",
    diagram: `- **Timeout** → _proof status_ → unknown
- **Checked mode** → _no proof_ → retain guard`
  },
  {
    level: "Advanced",
    prompt: "An open resource moves from handle A to handle B via take!. Which statements hold afterward?",
    correct: ["B owns the open capability", "A can no longer use that capability"],
    alternatives: ["A keeps a usable read handle", "B starts in a new unopened state"],
    hint: "Follow the permission as well as the resource.",
    explanation: "The move transfers the current protocol state along with unique ownership. It creates no second handle.",
    diagram: `- **A owns Open** → _take!_ → A consumed
- **Transferred capability** → _arrives at B_ → B owns Open`
  },
  {
    level: "Advanced",
    prompt: "A client sends a state-changing unary request. Which event justifies issuing the next protocol handle?",
    correct: ["A correlated success reply after commit"],
    alternatives: ["Mailbox admission", "A timeout after transmission", "Completion of the local send"],
    hint: "When does the caller know the remote transition succeeded?",
    explanation: "Sending establishes intent. An uncertain outcome requires resynchronization before the client can rely on the new state.",
    diagram: `- **Request** → _queue admission_ → outcome pending
- **Commit** → _matched success_ → next handle`
  },
  {
    level: "Advanced",
    prompt: "A task pauses on worker thread A and resumes on worker thread B. Which parts follow it?",
    correct: ["Its logical execution identity", "Its saved continuation"],
    alternatives: ["The operating system ID of worker thread A", "The thread-local storage of worker thread A"],
    hint: "Which information belongs to the computation itself?",
    explanation: "The task keeps its local variables and its place in the code. A task can resume on a different carrier thread.",
    marbles: {
      title: "One task resumes on a different thread",
      lanes: [
        ["Thread A", "Run", "Pause", ""],
        ["Thread B", "", "", "Resume"]
      ]
    },
    diagram: `- **Worker thread A** → _save locals_ → continuation
- **Worker thread B** → _restore locals_ → same task`
  },
  {
    level: "Intermediate",
    prompt: "How does a direct call to a suspending Atto function returning int differ from calling a JavaScript async function returning 3?",
    correct: ["Atto keeps the declared int result", "JavaScript returns a Promise for the value"],
    alternatives: ["Atto wraps every result in a Future", "JavaScript returns a plain number on a cache hit"],
    hint: "Inspect the value the caller receives directly.",
    explanation: "A suspension effect describes execution. JavaScript async functions also wrap the result in a Promise even when the value is ready.",
    diagram: `- **Atto** → _direct call_ → int
- **JavaScript** → _async call_ → Promise`
  },
  {
    level: "Advanced",
    prompt: "Which changes could reduce competition for a lock on a busy heap?",
    correct: ["Keep most mutations local to its actor", "Limit carrier threads sharing the memory domain"],
    alternatives: ["Replace per-domain locks with one global lock for unrelated heaps", "Route more simultaneous writers to the same critical section"],
    hint: "How many worker threads compete for the same cache lines?",
    explanation: "Locality and bounded thread-pools reduce competition. Thread-pool sizing is runtime guidance that varies with hardware and backend.",
    diagram: `- **Private state** → _fewer writers_ → less contention
- **Bounded thread-pool** → _limit contenders_ → less lock pressure`
  },
  {
    level: "Advanced",
    prompt: "A trusted host starts an untrusted plugin actor. What placement satisfies the proposal?",
    correct: ["A verified tenant sandbox with host-issued admission"],
    alternatives: ["A private thread-pool alone", "A serial actor in the trusted thread-pool"],
    hint: "Which boundary enforces access to host resources?",
    explanation: "The code’s trust requirements survive the call from trusted code. Restricting threads alone cannot enforce permissions.",
    diagram: `- **Plugin** → _host validation_ → TenantAdmission
- **Admitted code** → _bounded grants_ → confined execution`
  },
  {
    level: "Advanced",
    prompt: "How do shared and isolated trusted actors differ in worker thread allocation?",
    correct: ["Shared actors use a common bounded thread-pool", "An isolated actor gets a private thread-pool subject to quotas"],
    alternatives: ["Isolated actors share a single private thread-pool with each other", "Shared actors require one thread per actor"],
    hint: "Draw the thread-pool used by two actors of each class.",
    explanation: "Isolation here controls scheduling resources. Both classes remain trusted and subject to worker thread budgets.",
    diagram: `- **Shared A and B** → _first work_ → common thread-pool
- **Isolated C** → _first work_ → private thread-pool C`
  },
  {
    level: "Advanced",
    prompt: "Which layer should own a Left-Right implementation that allocates both replicas on the heap?",
    correct: ["alloc"],
    alternatives: ["core", "The OS integration layer of std"],
    hint: "Which dependency does creating the replicas introduce?",
    explanation: "The heap-backed version needs allocation support. Scheduler-aware waiting may separately require std.",
    diagram: `- **Scalar atomics** → _no allocator_ → core
- **Heap replicas** → _need allocation_ → alloc`
  },
  {
    level: "Advanced",
    prompt: "A bounded channel closes after accepting two values. Which behavior preserves its delivery contract?",
    correct: ["Allow the receiver to drain accepted values", "Settle pending operations according to close rules"],
    alternatives: ["Discard accepted values immediately", "Keep admitting new sends until the buffer fills"],
    hint: "Distinguish accepted data from a new send.",
    explanation: "Closing stops new admission. Existing values and waiters still need defined outcomes.",
    marbles: {
      title: "Two accepted values survive closure",
      lanes: [
        ["Channel", "A, B", "Close", "", ""],
        ["Receiver", "", "", "Get A", "Get B"]
      ]
    },
    diagram: `- **Accepted items** → _close_ → drain queue
- **New send** → _closed channel_ → reject`
  },
  {
    level: "Advanced",
    prompt: "Which failure can an ordinary matching catch handle directly under the proposal?",
    correct: ["throw"],
    alternatives: ["raise", "panic"],
    hint: "Which route stays in checked error handling?",
    explanation: "A raise bypasses ordinary catch. A panic terminates the actor generation and routes failure to supervision.",
    diagram: `- **Checked failure** → _matching catch_ → throw
- **Escalated failure** → _eligible recover_ → raise
- **Terminal failure** → _notify supervisor_ → panic`
  },
  {
    level: "Advanced",
    prompt: "An actor joins an ActorGroup. What can membership provide without a separate subscription or supervision grant?",
    correct: ["Discovery within the group", "Participation in group routing"],
    alternatives: ["A subscription to the group’s topics", "Authority to restart group members"],
    hint: "Which actions need another relationship beyond membership?",
    explanation: "Group membership identifies participants. Subscriptions govern topic delivery, mailboxes accept messages and supervisors govern lifecycle.",
    diagram: `- **Group** → _membership_ → routing
- **Topic** → _subscription_ → event delivery`
  },
  {
    level: "Intermediate",
    prompt: "Which Theater component should define restart policy for a service tree?",
    correct: ["Director"],
    alternatives: ["Ensemble", "The mailbox admission policy"],
    hint: "Is the decision about lifecycle or group communication?",
    explanation: "Theater plays a role similar to OTP in organizing services. Director builds supervision policy on runtime primitives.",
    diagram: `- **Child fails** → _apply lifecycle policy_ → Director
- **Member joins** → _update group routing_ → Ensemble`
  },
  {
    level: "Advanced",
    prompt: "An application shares a process with ingress actors. Where can its declared supervision policy live?",
    correct: ["Below the runtime-created root for its domain"],
    alternatives: ["In a replacement root minted by the application", "In the ingress group’s membership list"],
    hint: "Which part of the tree must the runtime authenticate?",
    explanation: "Co-hosting leaves the runtime responsible for the root. Application policy can govern an authorized subtree.",
    diagram: `- **Runtime** → _create root_ → domain supervisor
- **Application** → _install policy_ → managed subtree`
  },
  {
    level: "Advanced",
    prompt: "Which evidence can establish that a host meets the network and placement requirements of an untrusted tenant?",
    correct: ["An explicit network capability covering the endpoint", "Confirmation that the required side-channel protections are available"],
    alternatives: ["Whether another tenant already has access to the same endpoint", "Whether the guest requested the endpoint without an approved grant"],
    hint: "Separate permission to use a resource from safety of placement.",
    explanation: "Network access starts denied. Even a valid grant cannot compensate for a host that fails required isolation policy.",
    diagram: `- **Network request** → _check grants_ → allowed scope
- **CPU placement** → _check policy_ → admit or reject`
  },
  {
    level: "Easy",
    prompt: "Thousands of actors run the same program. Where should the instructions they all use be stored?",
    correct: ["In a protected shareable executable image"],
    alternatives: ["In a private writable copy in each actor’s heap", "In a single writable code buffer shared across tenants"],
    hint: "If one actor increments its counter, what changes for that actor and what stays the same for everyone?",
    explanation: "All the actors can share one protected copy of the code that increments a counter. Each actor keeps its own count in its private heap, so incrementing one counter leaves the others unchanged.",
    diagram: `- **Program** → _protected image_ → shared instructions
- **Actor** → _private heap_ → mutable values`,
    example: `| One process | Used by | Shared image |
| --- | --- | --- |
| Host code | OresVM | Scheduler |
| App code | All 1,000 actors | Increment handler |

| Private state | Alice · Tenant A | Bob · Tenant B |
| --- | --- | --- |
| Mailbox | Receives +1 | No message |
| Actor count | 7 → 8 | 42 → 42 |
| Tenant settings | Alice’s | Bob’s |`
  },
  {
    level: "Easy",
    prompt: "A and B are separate Atto actors running the same Counter code. A’s count starts at 4 and B’s at 9. Only A gets an Increment message, which adds 1. What are the counts after A finishes handling the message?",
    correct: ["A is 5 and B is 9"],
    alternatives: ["A is 5 and B is 10", "A and B are both 5", "A is 4 and B is 9"],
    hint: "The actors share the instructions for adding 1. Which actor’s mailbox gets the message, and whose count does the handler update?",
    explanation: "Both actors use the same Increment code, but each stores its own count in its private heap. Putting the message in A’s mailbox leaves both counts unchanged. When A runs the handler, it reads 4 and writes 5. B receives no message, so its count stays at 9.",
    marbles: {
      title: "Only A handles Increment",
      lanes: [
        ["Message", "Before", "Queued at A", "Handled"],
        ["A’s count", "4", "4", "5"],
        ["B’s count", "9", "9", "9"]
      ]
    },
    diagram: `- **Actor A** → _handles Increment_ → its private count rises to 5
- **Actor B** → _receives no message_ → its private count stays at 9`
  },
  {
    level: "Intermediate",
    prompt: "Actor A stops while B still runs their shared code. Which resource must remain available to B?",
    correct: ["The executable image B uses"],
    alternatives: ["A’s private actor heap", "The saved frame of A’s completed receive"],
    hint: "Which resource still has a live consumer?",
    explanation: "Code lifetime follows all users of the image. A’s private allocations have their own retirement path.",
    diagram: `- **Actor A** → _retire_ → release private state
- **Actor B** → _still running_ → retain image`
  },
  {
    level: "Intermediate",
    prompt: "Which boundary decides whether an actor may open a host file?",
    correct: ["The tenant and host capability policy"],
    alternatives: ["The actor’s heap ownership rules", "The actor’s scheduling domain alone"],
    hint: "Is the request about addressing memory or exercising authority?",
    explanation: "A private heap limits data access inside the program. Host operations require separately granted authority.",
    diagram: `- **Heap boundary** → _local data_ → ownership
- **Tenant policy** → _host file_ → permission check`
  },
  {
    level: "Easy",
    prompt: "Cart and Checkout are separate Atto actors. Cart has 3 items and stores that count 48 bytes from the start of its private heap. If Cart sends Checkout the number 48, can Checkout use it to read the count?",
    correct: ["No. Checkout receives the number 48 and must ask Cart for the count"],
    alternatives: [
      "Yes. Checkout can read Cart’s memory at that location because Cart sent the number",
      "Yes. Reading 48 bytes from the start of Checkout’s own heap finds the same count",
      "Yes. The runtime automatically replaces 48 with the value stored there"
    ],
    hint: "The number 48 measures a distance. From the start of whose memory?",
    explanation: "The number 48 is a heap offset*. It tells Cart where it stored the count. Sending that integer gives Checkout no permission to read Cart’s private memory. Checkout can instead send GetItemCount to Cart. Cart reads its own heap and replies with the value 3.\n\n* A heap offset is a distance in bytes from the start of a particular heap. The same offset in a different actor’s heap refers to a different location.",
    marbles: {
      title: "Ask Cart for the value",
      lanes: [
        ["Checkout", "Ask", "Wait", "Gets 3"],
        ["Cart", "Get request", "Read 3", "Send 3"]
      ]
    },
    diagram: `- **Send the offset** → _Checkout receives 48_ → no access to Cart’s memory
- **Send the count** → _Checkout receives 3_ → knows how many items are in Cart`
  },
  {
    level: "Intermediate",
    prompt: "A uniquely owned temporary reaches its last legal use. What lets Atto reclaim it without a tracing pass?",
    correct: ["Compiler-established lifetime and cleanup rules"],
    alternatives: ["Waiting for the enclosing actor to become idle", "Waiting for the allocating thread to exit"],
    hint: "What proves the object cannot be used again?",
    explanation: "Ownership analysis can schedule cleanup when access ends. Queue and thread counts do not describe remaining references.",
    diagram: `- **Unique owner** → _lifetime ends_ → run cleanup
- **Released storage** → _allocator_ → available for reuse`
  },
  {
    level: "Advanced",
    prompt: "Which conditions support moving a buffer without copying its bytes?",
    correct: ["The sender relinquishes conflicting access", "The allocation remains valid for the receiver", "The transfer is authorized"],
    alternatives: ["Both actors happen to run on the same thread"],
    hint: "Who may access the bytes after handoff?",
    explanation: "A zero-copy move changes who may use existing storage. That storage must outlive the handoff and be accessible under policy.",
    diagram: `- **Sender** → _relinquish buffer_ → handoff
- **Receiver** → _valid storage_ → new owner`
  },
  {
    level: "Advanced",
    prompt: "Why might moving a buffer across TenantVMs require copying the bytes into new storage?",
    correct: ["The destination may lack permission to map the source allocation", "The allocation may depend on a source-only allocator"],
    alternatives: ["The receiver runs on a different thread even though storage and permissions are compatible"],
    hint: "Can the receiver safely access and eventually release the storage?",
    explanation: "A move is safe only if the destination can legally retain and release the allocation. Otherwise use an approved copying path or reject it.",
    diagram: `- **Source** → _allocator lifetime_ → check provenance
- **Destination** → _mapping rights_ → check authority`
  },
  {
    level: "Advanced",
    prompt: "A sender dies during a buffer handoff. Which final outcomes preserve ownership?",
    correct: ["Commit the move to one receiver", "Reclaim the buffer once if the transfer aborts"],
    alternatives: ["Reclaim the buffer on sender exit even after a committed move", "Let both sides retain independent cleanup rights"],
    hint: "Assign responsibility for cleanup on each side of commit.",
    explanation: "Settlement must distinguish an aborted move from a committed one. That distinction prevents both leaks and double release.",
    diagram: `- **Before commit** → _abort safely_ → release once
- **After commit** → _receiver owns_ → receiver releases`
  },
  {
    level: "Intermediate",
    prompt: "Two actors read a shared lookup table. What makes the sharing compatible with exclusive mutation rules?",
    correct: ["No alias can modify the published table"],
    alternatives: ["Only the two active readers have read-only aliases while a third actor can write", "The table structure is frozen but referenced entries remain writable"],
    hint: "Could a third reference still write to the table?",
    explanation: "Transitive immutability removes conflicting writes, so readers can access the same data concurrently.",
    diagram: `- **Frozen table** → _reader A_ → stable view
- **Frozen table** → _reader B_ → same stable view`
  },
  {
    level: "Advanced",
    prompt: "An actor changes its private index from a list to a map. When can a client avoid recompilation?",
    correct: ["Its recorded dependencies and protocol remain valid"],
    alternatives: ["The client runs in a different process regardless of its build dependencies", "The actor keeps the same name even if its protocol changes"],
    hint: "Can the client observe the storage representation through its contract?",
    explanation: "Private layout changes can stay local when the client depends only on stable facts about the message interface.",
    diagram: `- **Actor** → _private index_ → rebuild locally
- **Client** → _unchanged dependencies_ → reuse build`
  },
  {
    level: "Easy",
    prompt: "You edit a private helper function that only the Cart actor can call. It now adds up prices in one pass instead of two. Checkout still sends GetTotal and receives the same total as an integer in cents. During an incremental build, what can the Atto compiler check to decide which code needs rebuilding?",
    correct: [
      "The package’s public interface, including the functions and types it exports",
      "The namespace containing Cart, to see whether the names other code uses still refer to the same definitions",
      "Cart’s message protocol, including the GetTotal request and the type of its reply"
    ],
    alternatives: [
      "Which worker thread ran Cart during the last checkout",
      "How many GetTotal messages are waiting in Cart’s mailbox"
    ],
    hint: "Checkout knows how to ask for a total and what the reply means. Does it also need to know how many times Cart loops over the prices?",
    explanation: "Checkout cannot call Cart’s private helper. It relies on Cart’s public message contract instead. Checkout sends GetTotal and expects an integer in cents. An incremental build recompiles the changed code and can reuse Checkout’s compiled code if all its dependencies still match. Changing the reply to a string would force the compiler to recheck Checkout.",
    diagram: `- **Cart** → _change the loop inside the helper_ → rebuild the changed code
- **Checkout** → _verify all dependencies still match_ → reuse compiled code
- **Different reply type** → _integer becomes a string_ → recheck Checkout`
  },
  {
    level: "Intermediate",
    prompt: "An Atto process loads a native image-resizing library at startup. Why is that compatible with ahead-of-time compilation (AOT)?",
    correct: ["The library already contains machine code, so the loader only needs to make that code available to the Atto process"],
    alternatives: ["AOT allows the process to compile the library from source the first time it resizes an image", "The Atto runtime interprets the library’s source code each time it resizes an image"],
    hint: "When the process starts, does the library contain source code waiting to be compiled or instructions the CPU can already execute?",
    explanation: "AOT describes when the code is compiled. The library’s resize function was compiled into machine code before the Atto process started. At startup, the operating system’s loader maps the library into the process and connects the program’s calls to that function. This is dynamic linking*. The process can now resize an image without running a compiler.\\n\\n* Dynamic linking connects a program to functions in a separately compiled library when the program loads or runs.",
    diagram: `- **Before startup** → _compile the resize function_ → native library
- **Atto process starts** → _load and link the library_ → resize function ready to call`
  },
  {
    level: "Intermediate",
    prompt: "Can OresVM load a new actor while the app is running without interpreting its code?",
    correct: ["Yes. OresVM can load a validated actor compiled ahead of time and schedule its compiled handlers."],
    alternatives: [
      "No. Code added after startup must run through an interpreter until the app restarts.",
      "No. The first message must trigger JIT compilation of the actor’s handler.",
      "Yes. Loading the new code automatically replaces all running instances and their state."
    ],
    hint: "A server starts at noon. At 2 pm it receives an actor compiled that morning. Which step still needs to happen?",
    explanation: "Ahead-of-time (AOT) describes when the compiler generates instructions. Dynamic loading describes when OresVM brings those instructions into a running system. A compiler can build an actor on another machine and deliver it to a server that is already running.",
    diagram: `- **Build time** → _compile actor_ → native code
- **Load time** → _validate and link_ → ready to dispatch`,
    graphic: "loading-map"
  },
  {
    level: "Advanced",
    prompt: "An old image has no running frames but one suspended continuation. When may the host unload it?",
    correct: ["After the continuation and all other references retire"],
    alternatives: ["As soon as active CPU use drops to zero", "As soon as a replacement image loads"],
    hint: "Where will the saved return address lead?",
    explanation: "A suspended frame may resume in old code. Idle CPU time gives no evidence that the image is unused.",
    diagram: `- **Suspended frame** → _saved address_ → keep old code
- **Last reference** → _retires_ → unload permitted`
  },
  {
    level: "Advanced",
    prompt: "Two versions serve different actor instances during rollout. What must the host preserve?",
    correct: ["Routing to the intended version", "Compatible state and protocol contracts for each instance"],
    alternatives: ["Shared writable state across both schemas without conversion", "A single unversioned routing entry that cannot distinguish instances"],
    hint: "Which code understands each instance’s state?",
    explanation: "Versioned routing lets each instance use compatible code. Any crossing between versions still requires compatibility checks.",
    diagram: `- **Old instance** → _schema 1_ → version 1
- **New instance** → _schema 2_ → version 2`
  },
  {
    level: "Advanced",
    prompt: "A client compiles without the actor implementation. What information does it need at the boundary?",
    correct: ["Message representations", "Ownership and transfer rules", "Declared effects and protocol operations"],
    alternatives: ["The order of private fields that never appear in the interface"],
    hint: "What does the sender rely on to construct a valid request?",
    explanation: "An explicit protocol lets both sides agree on calls and effects while leaving private storage independent.",
    diagram: `- **Client** → _encode message_ → agreed layout
- **Receiver** → _consume value_ → agreed ownership`
  },
  {
    level: "Intermediate",
    prompt: "Which benefits can independent compiler backends provide?",
    correct: ["Support for more deployment targets", "Independent results for the same conformance tests"],
    alternatives: ["Proof of language-wide equivalence from agreement on one benchmark"],
    hint: "What can comparing two runs actually establish?",
    explanation: "Different targets broaden deployment choices. Agreement on shared tests supplies evidence scoped to those cases.",
    diagram: `- **Same program** → _backend A_ → observed result A
- **Same program** → _backend B_ → compare result B`
  },
  {
    level: "Intermediate",
    prompt: "Two backends emit different instructions for the same deterministic calculation. What should a parity test compare?",
    correct: ["The specified result and observable effects"],
    alternatives: ["The register numbers used", "The exact sequence of native opcodes"],
    hint: "What can the program’s caller observe?",
    explanation: "Instruction selection varies by architecture. Both implementations must preserve the specified behavior.",
    diagram: `- **Target A** → _native sequence A_ → result 42
- **Target B** → _native sequence B_ → result 42`
  },
  {
    level: "Easy",
    prompt: "An AddItem message is waiting in the Cart actor’s mailbox. Cart’s receive handler was compiled ahead of time and hasn’t started processing this message yet. What does OresVM, the Atto runtime, do next?",
    correct: [
      "Check whether Cart can start another handler under its concurrency and resource limits",
      "When those limits allow, schedule the compiled receive handler on an eligible worker thread"
    ],
    alternatives: [
      "Resolve the handler’s source-level types again for each AddItem message",
      "Compile the receive handler the first time an AddItem message arrives"
    ],
    hint: "If Cart is already handling as many messages as it’s allowed to, where does the next message wait?",
    explanation: "Delivery puts AddItem in Cart’s mailbox. The message can wait there while Cart is busy. Once Cart can handle another message and a worker thread is available, OresVM schedules the existing code to process AddItem. The compiler already checked the source types and built the handler before the program started.",
    marbles: {
      title: "Delivery happens before execution",
      lanes: [
        ["Mailbox", "Arrive", "Wait", "", ""],
        ["Runtime", "", "", "Schedule", ""],
        ["Handler", "", "", "", "Start"]
      ]
    },
    diagram: `- **Delivery** → _queue AddItem_ → message waits in Cart’s mailbox
- **OresVM** → _check Cart’s limits_ → keep waiting or schedule work
- **Worker thread** → _run Cart’s receive handler_ → process AddItem`
  },
  {
    level: "Easy",
    prompt: "A task in the Checkout actor pauses while waiting for a payment reply. The Atto runtime uses the same worker thread to run another task. Where are Checkout’s order ID and the next step to run saved?",
    correct: ["In the paused Checkout task’s own logical call stack*"],
    alternatives: ["In thread-local storage tied to the original worker thread", "In the next message in Checkout’s mailbox"],
    hint: "What if the runtime resumes the Checkout task on a different worker thread?",
    explanation: "The paused task keeps its local values, such as the order ID, and its place in the code. Together they form its continuation. A worker thread runs the task, but the saved state belongs to the task. That lets another eligible worker thread resume Checkout when the payment reply arrives.\n\n* A task’s logical call stack tracks its unfinished function calls, their local variables and where each call should return.",
    marbles: {
      title: "Checkout keeps its place while another task runs",
      lanes: [
        ["Thread 1", "Checkout", "Other task", "Other task"],
        ["Thread 2", "", "", "Checkout"],
        ["Payment", "Request", "", "Reply"]
      ]
    },
    diagram: `- **Checkout task** → _pauses for payment_ → keeps order ID and next step
- **Worker thread 1** → _runs another task_ → Checkout remains paused
- **Worker thread 2** → _resumes Checkout after reply_ → continues with the saved order ID`
  },
  {
    level: "Advanced",
    prompt: "A Rust type implements Send. What else must an Atto actor bridge validate before delivering it?",
    correct: ["The destination protocol accepts the value", "The transfer preserves actor heap ownership"],
    alternatives: ["The receiving worker thread uses the sender’s thread-local allocator"],
    hint: "Does a thread-safety trait describe the receiver’s message schema?",
    explanation: "Thread transfer safety alone does not describe which messages a receiver accepts or how their storage crosses heaps.",
    diagram: `- **Rust Send** → _thread transfer_ → type eligible
- **Actor transfer** → _protocol and ownership_ → delivery decision`
  },
  {
    level: "Intermediate",
    prompt: "Two receives in a concurrent actor await separate responses. What can coexist under suitable budgets?",
    correct: ["Two distinct suspended continuations", "Two pending response identities"],
    alternatives: ["One shared stack frame for both receives", "Two exclusive loans to the same field"],
    hint: "What must the runtime distinguish when one response arrives?",
    explanation: "Multiple paused invocations can retain independent state. Each still has to respect borrowing rules.",
    diagram: `- **Request A** → _wait for A_ → continuation A
- **Request B** → _wait for B_ → continuation B`
  },
  {
    level: "Easy",
    prompt: "Cart is one serial actor with two messages in its mailbox. Cart starts handling AddItem on worker thread 1. Cart isn’t pinned to a particular thread. When can the Atto runtime start Cart’s RemoveItem handler on worker thread 2?",
    correct: ["After Cart finishes handling AddItem, even though RemoveItem will run on a different thread"],
    alternatives: [
      "As soon as AddItem pauses to wait for a database reply",
      "Immediately, because the two worker threads can run both handlers at once",
      "Never, because a serial actor must handle every message on the same thread"
    ],
    hint: "If AddItem pauses for a database reply, has Cart finished handling that message?",
    explanation: "Cart is the same actor throughout. The two worker threads belong to the runtime’s thread-pool. No child actors are created. A serial actor handles one message at a time, so RemoveItem waits even while AddItem is paused. Once AddItem finishes, either eligible thread can run the next handler. Requiring the same thread every time is a separate rule called thread pinning.",
    marbles: {
      title: "Two threads, one serial Cart",
      lanes: [
        ["Thread 1", "Add", "Finish", "", ""],
        ["Thread 2", "", "", "Remove", "Finish"]
      ]
    },
    diagram: `- **Cart on thread 1** → _starts AddItem_ → RemoveItem stays queued
- **Cart waits for a reply** → _AddItem is unfinished_ → RemoveItem still waits
- **Cart finishes AddItem** → _runtime selects thread 2_ → same Cart starts RemoveItem`,
    figure: "actor"
  },
  {
    level: "Intermediate",
    prompt: "A filesystem call may block for seconds. Why move it to a blocking thread-pool?",
    correct: ["Keep scheduler worker threads available for runnable tasks"],
    alternatives: ["Guarantee cancellation of a running system call", "Turn the blocking API into nonblocking kernel I/O"],
    hint: "What else could the blocked worker thread have executed?",
    explanation: "A blocking call ties up its thread. A separate thread-pool limits how much unrelated work stalls.",
    diagram: `- **Blocking thread-pool** → _disk wait_ → worker thread occupied
- **Scheduler thread-pool** → _ready tasks_ → continue running`
  },
  {
    level: "Easy",
    prompt: "An actor’s message handler tries to read from a socket, but no data has arrived yet. How can the runtime let the carrier thread run other work and still finish the read?",
    correct: [
      "Save where the handler paused and the local values it will need when it resumes",
      "Let the carrier thread run another task while the handler waits",
      "Resume the handler when the runtime confirms the socket is ready for this read"
    ],
    alternatives: ["Keep the carrier thread in a loop checking the socket until data arrives"],
    hint: "The handler needs the data. Does the thread running it have to wait too?",
    explanation: "Suppose the handler is waiting for a reply about order 42. The runtime saves the order ID and where to continue in the code. That saved state is called a continuation. The carrier thread can run another task in the meantime. When the socket is ready, the handler can pick up where it left off.",
    marbles: {
      title: "The thread stays useful during a socket wait",
      lanes: [
        ["Handler", "Read", "Pause", "", "Resume"],
        ["Thread", "Read", "Other task", "Other task", "Read"],
        ["Socket", "", "Empty", "Ready", ""]
      ]
    },
    diagram: `- **No data yet** → _pause the handler_ → carrier thread available
- **Socket ready** → _confirm the pending read_ → resume the handler`,
    example: `| Socket read | Handler | Carrier thread |
| --- | --- | --- |
| Start | Requests data for order 42 | Runs the handler |
| No data yet | Pauses with order ID 42 saved | Runs another task |
| Data arrives | Resumes with order ID 42 | Runs the next step |`
  },
  {
    level: "Intermediate",
    prompt: "Your compiled Atto app is the guest. OresVM, the runtime managing it, is the host. You limit the app to one worker thread, but a profiler shows several threads in the process. How is that possible?",
    correct: ["One worker thread runs the app’s actors and tasks. OresVM can use other threads for network I/O and message delivery."],
    alternatives: [
      "Each actor gets its own worker thread. The single-thread limit applies separately to every actor.",
      "The limit applies only while the app starts. Once requests arrive, several threads can run its handlers in parallel.",
      "The profiler proves the limit failed because every thread in the process runs application code."
    ],
    hint: "A socket receives a payment reply. Is detecting incoming bytes the same job as running the checkout actor’s payment logic?",
    explanation: "A profiler counts all the threads in a process. The guest setting limits how many worker threads can execute this app’s code at once. To check the limit, look at what each thread is actually doing.",
    diagram: `- **Guest thread** → _checkout pauses_ → inventory can run
- **Host network thread** → _detect reply_ → signal readiness`,
    graphic: "guest-host-map"
  },
  {
    level: "Advanced",
    prompt: "An I/O completion arrives twice after a wait slot has been reused. What should distinguish the old wake from the new one?",
    correct: ["A generation-fenced, single-use wait identity"],
    alternatives: ["The slot number alone", "The ID of the current worker thread"],
    hint: "Which identifiers might be recycled?",
    explanation: "A recycled slot can refer to unrelated work. Validating a fresh ticket prevents replay from waking the wrong invocation.",
    diagram: `- **First completion** → _consume ticket_ → resume once
- **Duplicate** → _spent ticket_ → ignore`
  },
  {
    level: "Advanced",
    prompt: "A mutable borrow remains live across a suspension point. Which facts must the checker establish to allow it?",
    correct: ["The storage survives the pause", "No conflicting access can occur", "The suspension contract permits the loan"],
    alternatives: ["The task usually resumes quickly"],
    hint: "What could happen between pause and resume?",
    explanation: "Even a short pause can admit interfering work. Without proof of lifetime and exclusivity the loan cannot safely span the pause.",
    diagram: `- **Borrow** → _pause_ → storage must live
- **Other work** → _check aliases_ → no competing access`
  },
  {
    level: "Easy",
    prompt: "An Atto actor tracks a chess game. You want to try two different moves from the same board position and play out both games independently. Which operation lets you do that?",
    correct: ["fork!"],
    alternatives: ["checkpoint!", "migrate!"],
    hint: "After you make a move in one game, what should happen to the board in the other game?",
    explanation: "With fork!, both actors start from the same board position. Moving a knight in one game leaves it in place in the other. A checkpoint saves a position for later, while migration moves the same actor to another host.",
    diagram: `- **Save state** → _restore later_ → checkpoint!
- **Branch state** → _continue both runs_ → fork!
- **Move state** → _continue on a new host_ → migrate!`
  },
  {
    level: "Intermediate",
    prompt: "A deployment retains immutable versioned binaries. What can a checkpoint store to locate compatible code?",
    correct: ["A validated reference to the required artifact version"],
    alternatives: ["A pointer into the old process’s code pages", "The unversioned name of the latest build"],
    hint: "What identifier survives a restart and a new deployment?",
    explanation: "A stable reference lets recovery reuse retained code without embedding its instructions. A raw address expires with the process.",
    diagram: `- **Checkpoint** → _artifact identity_ → locate version
- **Restore** → _validate compatibility_ → load code`
  },
  {
    level: "Intermediate",
    prompt: "Which choices reduce active resource use while an actor hibernates?",
    correct: ["Persist the state needed to resume", "Release idle execution resources"],
    alternatives: ["Reserve a dedicated worker thread until mail arrives", "Poll continuously for new requests"],
    hint: "What must survive even when no handler runs?",
    explanation: "Persistent state and routing identity allow a dormant actor to give up active resources between requests.",
    diagram: `- **Actor state** → _persist_ → durable record
- **Idle resources** → _release_ → capacity for others`
  },
  {
    level: "Intermediate",
    prompt: "A cart hibernates with two items. A request to add a third arrives. Which steps preserve delivery and ownership?",
    correct: ["Resolve its durable identity", "Restore state under a valid ownership claim", "Deliver through the restored mailbox"],
    alternatives: ["Process the message against empty state while restoration is pending"],
    hint: "What must be true before the first handler runs?",
    explanation: "Reactivation reconnects pending work to the correct state. Independent fresh instances could process the same identity inconsistently.",
    diagram: `- **Incoming mail** → _resolve owner_ → reactivation
- **Saved state** → _restore_ → handle mail`,
    example: `| Step | Action | Items |
| --- | --- | --- |
| Sleep | Save | 2 |
| Wake | Restore | 2 |
| Handle | Add one | 3 |`
  },
  {
    level: "Intermediate",
    prompt: "An actor needs to update an order and its local audit entry together. Why use a local SQLite transaction?",
    correct: ["Commit or roll back both local changes as a unit"],
    alternatives: ["Commit the remote replica as part of the local transaction", "Guarantee that a retried request has no repeated effects"],
    hint: "Which records participate in the same local commit?",
    explanation: "A local database provides transactional persistence near the actor. Distributed ownership and replication require separate mechanisms.",
    diagram: `- **Order update** → _same transaction_ → audit entry
- **Commit fails** → _rollback_ → neither published`
  },
  {
    level: "Advanced",
    prompt: "Which inputs can support a consistent backup of an active SQLite-backed actor?",
    correct: ["A coordinated database snapshot", "An ordered sequence of compatible log segments with a known base"],
    alternatives: ["Uncoordinated copies of pages taken across different commits", "Log segments with gaps after the last snapshot"],
    hint: "Can recovery reconstruct one coherent point in time?",
    explanation: "A usable backup needs consistent contents and a known replay order. Mixing pages across commits can lose that consistency.",
    diagram: `- **Base snapshot** → _apply ordered log_ → recovered state
- **Background service** → _upload snapshot_ → remote copy`
  },
  {
    level: "Advanced",
    prompt: "After migration, the old host reconnects and tries to write. What stops it from overwriting newer state?",
    correct: ["The storage service rejects its obsolete ownership epoch"],
    alternatives: ["The new host has a faster clock", "The old host received a stop request"],
    hint: "Which component can refuse a stale write even after a network partition?",
    explanation: "An authority issues a newer epoch and the write path checks it. A delayed stop message cannot enforce exclusivity.",
    diagram: `- **Host A** → _epoch 6_ → reject write
- **Host B** → _current epoch 7_ → accept write`
  },
  {
    level: "Advanced",
    prompt: "A mailbox redelivers a request after an acknowledgment was lost. What lets recovery recognize the retry?",
    correct: ["A stable request ID", "A durable record of completed IDs"],
    alternatives: ["A fresh random ID for every retry", "The current queue position"],
    hint: "What information survives both retry and restart?",
    explanation: "Retries must retain the same identity. A durable completion record lets the receiver distinguish a replay from new work.",
    marbles: {
      title: "A retry keeps the same request ID",
      lanes: [
        ["Request", "ID 42", "", "ID 42"],
        ["Receiver", "Save", "Ack lost", "Skip retry"]
      ]
    },
    diagram: `- **First delivery** → _record ID 42_ → completed
- **Retry** → _look up ID 42_ → already handled`
  },
  {
    level: "Advanced",
    prompt: "An actor crashes after a payment succeeds but before recording success. Which mechanisms can prevent a second charge?",
    correct: ["Reuse an idempotency key enforced by the payment service", "Use a transaction that covers the effect and its record"],
    alternatives: ["Rely on persistence of the incoming message alone", "Assign a new payment key to the retry"],
    hint: "Which system knows whether money already moved?",
    explanation: "The external service may have committed before the actor crashed. Local message durability alone cannot disambiguate that outcome.",
    diagram: `- **First charge** → _key K_ → payment recorded
- **Retry** → _same key K_ → prior result`
  },
  {
    level: "Intermediate",
    prompt: "Where does Atto aim to define durable actor behavior across deployments?",
    correct: ["In portable language and runtime contracts"],
    alternatives: ["In one hosting provider’s deployment API", "In the storage format of one database engine"],
    hint: "Would moving providers change what a checkpoint means?",
    explanation: "The distinction concerns where developers obtain the abstraction. Portability remains a design goal that each runtime must demonstrate.",
    diagram: `- **Atto goal** → _defined by_ → language and runtime
- **Durable Objects** → _defined by_ → hosted platform`
  },
  {
    level: "Easy",
    prompt: "An Atto store could handle incoming HTTP requests and save orders with helper functions inside the Checkout actor. Instead, it uses two separate actors called HttpRouter and OrderStorage. What changes when those services are actors themselves?",
    correct: [
      "HttpRouter can send requests to Checkout, and Checkout can send SaveOrder messages to OrderStorage through its mailbox",
      "OrderStorage can keep pending writes in its own private heap, separate from Checkout’s state",
      "A supervisor can restart OrderStorage after a crash while leaving Checkout running"
    ],
    alternatives: [
      "Each service actor needs its own operating-system process",
      "OrderStorage automatically becomes Checkout’s supervisor because Checkout uses it",
      "Restarting OrderStorage guarantees that every pending order was saved"
    ],
    hint: "If storage code crashes, can a supervisor restart just a helper function inside Checkout? What changes if OrderStorage has its own actor identity?",
    explanation: "A helper function runs as part of Checkout. It has no mailbox or independent lifetime, so a supervisor cannot restart it separately. HttpRouter and OrderStorage are ordinary Atto actors with their own identities, mailboxes and private heaps. Their jobs make them services. If OrderStorage crashes before replying, its supervisor can restart it independently. Checkout still needs to find out whether the write succeeded before retrying, because a restart alone cannot recover an unsaved order.",
    diagram: `- **HttpRouter** → _receives an HTTP request_ → sends Checkout a message
- **Checkout** → _sends SaveOrder_ → OrderStorage writes the order
- **OrderStorage crashes** → _supervisor restarts OrderStorage_ → Checkout can keep running`,
    example: `- Root supervisor · owned by OresVM
  - Platform supervisor
    - HttpRouter actor
    - OrderStorage actor
  - Application supervisor
    - Cart actor
    - Checkout actor`
  },
  {
    level: "Intermediate",
    prompt: "One server hosts 1,000 tenants running the same Atto app. Why might 1,000 TenantVMs in one OresVM process use less RAM than 1,000 separate processes?",
    correct: ["Compatible tenants can reuse compiled code and some host services while keeping their writable state separate."],
    alternatives: [
      "The operating system always stores a separate physical copy of every instruction for each process.",
      "All tenants can use the same writable actor heap because the app is identical.",
      "Only the first TenantVM needs mailboxes, execution stacks and permission checks."
    ],
    hint: "Which costs repeat for every tenant, and which could a host pay once?",
    explanation: "Think of a scheduler, a thread-pool and a loaded application. Separate processes can duplicate runtime bookkeeping and thread resources. OresVM can share eligible services and protected code pages where policy permits. Each tenant still needs its own data and permissions, and untrusted tenants require separate thread-pools.\n\nOS processes can also share file-backed code pages. Savings depend on the workload. If private data dominates, the difference may be small.",
    diagram: `- **Shared code** → _reuse protected pages_ → potential memory savings
- **Tenant data** → _keep private_ → per-tenant cost`,
    example: `| Resource | Can share? | Example |
| --- | --- | --- |
| Code | If approved | App image |
| Host service | If permitted | Scheduler |
| Private state | No | Cart contents |`
  },
  {
    level: "Easy",
    prompt: "Two stores run the same Atto checkout program in separate processes on one server. Only Store A has permission to write to Store A’s orders file. What can the two stores safely share, and what stays private?",
    correct: [
      "The operating system can keep one copy of the program’s read-only instructions in memory for both stores",
      "Each checkout actor keeps its own customers’ order data in its private heap",
      "Store B still needs its own permission to write to Store A’s orders file"
    ],
    alternatives: [
      "Running the same checkout code lets Store B read Store A’s orders directly from its actor’s heap",
      "Store B inherits Store A’s file permissions when both run the same program"
    ],
    hint: "Both stores run the same code to save an order. Where does the order come from, and who checks whether the actor can write the file?",
    explanation: "The server can store the instructions for saving an order once. Each checkout actor supplies its own order data, and the host checks the caller’s permissions. If Store B tries to save an order to Store A’s file, the host denies the write even though both actors run identical code.",
    diagram: `- **Both stores** → _run the same program_ → read-only instructions can be shared
- **Store A** → _write to A’s orders file_ → allowed by A’s permission
- **Store B** → _write to A’s orders file_ → denied without permission`
  },
  {
    level: "Intermediate",
    prompt: "Why deploy more than one OS process even when co-hosting works?",
    correct: ["Contain process-wide failures", "Meet stricter isolation requirements", "Spread services across hosts"],
    alternatives: ["Share a single process-local address space across all worker processes"],
    hint: "What happens to co-hosted tenants if the entire process exits?",
    explanation: "Separating processes can limit failure impact and permit independent placement. Cross-process coordination then needs explicit communication.",
    diagram: `- **Process A** → _host failure_ → service A stops
- **Process B** → _separate host_ → service B can continue`
  },
  {
    level: "Intermediate",
    prompt: "An Atto store starts on Host A. Checkout sends AddItem messages to a durable cart actor named Cart-42. Later, the store adds Host B and moves Cart-42’s shard* there. Under Atto’s proposed routing design, how can Checkout keep using Cart-42 without losing saved items or letting both hosts update the cart?",
    correct: [
      "Map Cart-42 to a stable shard number from the start, even when Host A owns every shard",
      "Look up the shard’s current owner to decide whether to deliver AddItem locally or send it over the network",
      "Block the old owner’s writes and restore the saved cart on Host B before letting it handle new messages",
      "Have storage check the current owner and ownership version as part of each write, so a late write from Host A fails"
    ],
    alternatives: [
      "Use Cart-42’s memory address on Host A as its permanent address on Host B",
      "Copy the cart to Host B and let both hosts accept updates until every sender learns the new route"
    ],
    hint: "Checkout still knows the name Cart-42. What must the runtime look up to find it? What if Host A tries to save an old copy after Host B has taken over?",
    explanation: "Suppose Cart-42 maps to shard 7. At first, the placement map says Host A owns shard 7 at version 1. Checkout runs on A, so the runtime delivers AddItem locally.\\n\\nTo move the shard, the cluster records a new ownership version that blocks A from committing more writes. Host B restores the cart from a saved snapshot and replays changes committed since that snapshot. Only then does B start handling new messages.\\n\\nCheckout still addresses Cart-42. The updated map routes its messages to B over the network. A sender might still have an old route, so storage checks ownership in the same operation that saves the change. A delayed write from A using version 1 fails, even if A never learned about the move.\\n\\n* A virtual shard is a group of actor identities that the runtime assigns to a host as a unit. One host can own many shards. Moving shard 7 leaves the other shards on A.",
    marbles: {
      title: "Cart-42 stays in shard 7 during the move",
      lanes: [
        ["Host A", "Save", "Blocked", "", "Rejected"],
        ["Host B", "", "Restore", "Ready", "Save"],
        ["Shard 7", "A v1", "Move", "B v2", "B v2"]
      ]
    },
    diagram: `- **Before the move** → _Cart-42 maps to shard 7_ → local delivery on A
- **After the move** → _Cart-42 still maps to shard 7_ → network delivery to B
- **Late write from A** → _storage checks version 1 against 2_ → rejected`,
    example: `| Actor | Virtual shard | Before | After |
| --- | --- | --- | --- |
| Cart-42 | 7 | Host A | Host B |
| Cart-83 | 7 | Host A | Host B |
| Cart-19 | 3 | Host A | Host A |`
  },
  {
    level: "Advanced",
    prompt: "A team wants to replace HTTP ingress without restarting its application actors. What should it verify?",
    correct: ["The replacement accepts the existing protocol", "In-flight work has a defined handoff", "Retained state is compatible or migratable"],
    alternatives: ["The replacement will run on the same worker thread"],
    hint: "What do clients and pending requests depend on?",
    explanation: "An independent upgrade requires a controlled lifecycle transition. Protocol and state compatibility keep the surrounding services usable.",
    diagram: `- **Old ingress** → _drain work_ → switch point
- **New ingress** → _compatible API_ → clients continue`
  },
  {
    level: "Intermediate",
    prompt: "A deployment requests three replicas, but only two exist. Which component compares actual count with desired count?",
    correct: ["An infrastructure reconciler"],
    alternatives: ["A supervisor enforcing only a per-child restart limit", "A scheduler balancing runnable tasks"],
    hint: "Is the task restoring desired configuration or decoding a request?",
    explanation: "Reconciliation repeatedly compares observed resources with the desired configuration. A supervisor handles the lifecycle of its own children.",
    diagram: `- **Desired 3** → _observe 2_ → create one
- **Child failure** → _supervisor policy_ → restart decision`
  },
  {
    level: "Intermediate",
    prompt: "An Atto photo app needs private image storage and a queue for resize jobs. How could it declare those requirements before deployment?",
    correct: ["Describe the bucket, queue and required permissions in typed declarations or validated configuration."],
    alternatives: [
      "List the storage and queue SDKs as dependencies. Their package names specify the resources and limits.",
      "Give the app the production bucket URL. The deployment system can infer which operations it may perform.",
      "Start the app and record the resources it touches on the first request. Use that trace as the full requirements list."
    ],
    hint: "Installing a storage library lets the app make requests. How would a deployer know which bucket to provide or who may write to it?",
    explanation: "A declaration describes what the app needs. The deployment system can check whether the environment can supply it and whether policy allows the requested access.",
    diagram: `- **Upload actor** → _declare storage_ → private image bucket
- **Resize actor** → _declare job delivery_ → durable queue`,
    graphic: "infra-map"
  },
  {
    level: "Intermediate",
    prompt: "A planner must know that a service depends on a database. What does an infrastructure ontology add?",
    correct: ["Explicit resource types and relationships"],
    alternatives: ["A list of utilization readings", "A flat inventory of resource names"],
    hint: "How could software follow the dependency from one resource to another?",
    explanation: "A typed relationship lets tools traverse dependencies and validate plans. Measurements alone do not encode those relationships.",
    diagram: `- **Service** → _depends on_ → database
- **Database** → _requires_ → storage`
  },
  {
    level: "Intermediate",
    prompt: "Which responsibilities can coexist when Kubernetes hosts an Atto service?",
    correct: ["Kubernetes schedules a pod", "Atto supervises actors inside the running process"],
    alternatives: ["The actor supervisor chooses the cluster node for the pod", "Kubernetes decides the order of receives within the actor"],
    hint: "Locate each decision inside or outside the process.",
    explanation: "External orchestration manages deployment units. In-process supervision manages the actors within them.",
    diagram: `- **Cluster** → _schedule pod_ → running process
- **Process** → _supervise child_ → running actor`
  },
  {
    level: "Easy",
    prompt: "A store runs a third-party shipping plugin as an untrusted Atto actor. It receives a package weight by message and needs to contact a shipping service. The actor already has a private heap. What else must Atto’s proposed sandbox enforce?",
    correct: [
      "The plugin’s TenantVM must block attempts to read or change memory belonging to the host or another tenant",
      "The plugin must request network access through Atto’s SocketBroker, which checks that the host has granted permission to contact the shipping service"
    ],
    alternatives: [
      "Giving the plugin its own worker thread is enough to prevent it from reading the store’s memory",
      "The plugin can open a socket directly through the operating system if it knows the shipping service’s address"
    ],
    hint: "What stops the plugin from reading the store’s customer list in memory or sending data to a different server?",
    explanation: "A private heap tells us which data belongs to the actor. Memory confinement means the tenant sandbox (TenantVM) blocks the plugin from reading the store’s memory even if it guesses an address. Mediated access means a trusted host component checks requests. For example, SocketBroker can allow a connection to the shipping service and deny one to an unrelated server. The plugin cannot bypass that check by opening a socket directly.",
    diagram: `- **Read host memory** → _TenantVM enforces the memory boundary_ → blocked
- **Contact shipping service** → _SocketBroker finds a matching grant_ → allowed
- **Contact another server** → _SocketBroker finds no grant_ → denied`,
    graphic: "tenant-security-diagram"
  },
  {
    level: "Intermediate",
    prompt: "Which native-call behaviors would violate the confinement expected of an untrusted tenant?",
    correct: ["Accessing host files without a grant", "Reading memory outside the guest’s authorized range"],
    alternatives: ["An approved adapter rejects an operation outside the tenant’s grants", "The host validates a buffer before passing it to a library"],
    hint: "Which checks might disappear when control leaves guest code?",
    explanation: "A trusted adapter can validate inputs and enforce grants before invoking host functions. Arbitrary native code may operate outside those checks.",
    diagram: `- **Guest request** → _mediated API_ → policy checked
- **Raw native call** → _direct OS access_ → possible bypass`
  },
  {
    level: "Easy",
    prompt: "An Atto reporting actor reads orders and produces a daily sales report. It has no write access. Which designs let it save reports/sales.csv while protecting every other file in the reports bucket, even if the reporting actor sends the wrong filename?",
    correct: [
      "The host grants the reporting actor write access only to reports/sales.csv",
      "The reporting actor sends the CSV data to a writer actor that can write only to reports/sales.csv and uses that fixed path"
    ],
    alternatives: [
      "The host grants write access to the whole bucket and the reporting actor defaults to sales.csv",
      "A writer actor with access to the whole bucket checks that the sender is the reporting actor, then writes to any filename it requests",
      "The supervisor sends the reporting actor the filename reports/sales.csv and leaves its permissions unchanged"
    ],
    hint: "Imagine the reporting actor accidentally requests payroll.csv. Who performs the write, and what would stop that file from being overwritten?",
    explanation: "A capability is permission to perform an action on a resource. Here, the only write needed is to reports/sales.csv. The host can give that permission to the reporting actor or to a separate writer actor that receives the CSV data in a message. This is least privilege. A filename alone grants no permission, and checking who sent a message still leaves the question of which file they can change.",
    diagram: `- **Direct write** → _host limits write access_ → only sales.csv can change
- **Writer actor** → _receives CSV data_ → writes to its fixed path
- **Unrestricted writer** → _trusts requested filename_ → payroll.csv could be overwritten`,
    example: `| Design | If the requested file is payroll.csv | Result |
| --- | --- | --- |
| File-specific permission | Host denies the write | Payroll is safe |
| Fixed-path writer | Writer uses only the CSV data | Sales report is saved |
| Bucket-wide permission | Host allows the write | Payroll can be overwritten |`
  },
  {
    level: "Advanced",
    prompt: "An application needs signatures but should never hold the signing key. What design fits?",
    correct: ["Request scoped signing operations from a separate broker"],
    alternatives: ["Copy the key into each actor heap", "Place the key in a process-wide environment variable"],
    hint: "Which side of the boundary needs the raw key?",
    explanation: "A broker can enforce request policy and keep key material outside the application process.",
    diagram: `- **Actor** → _authorized request_ → broker
- **Broker** → _use private key_ → return signature`
  },
  {
    level: "Intermediate",
    prompt: "What does a write-xor-execute policy prevent for one memory page?",
    correct: ["Granting write and execute permissions simultaneously"],
    alternatives: ["Mapping a page as read-only data", "Executing a sealed read-only code page"],
    hint: "Can a running program also rewrite the instructions on that page?",
    explanation: "Separating these permissions limits opportunities to modify executable instructions while the page can run.",
    diagram: `- **Writable page** → _prepare contents_ → execution disabled
- **Executable page** → _run code_ → writes disabled`
  },
  {
    level: "Advanced",
    prompt: "A host enforces read-only code mappings. Which risks still need separate controls?",
    correct: ["Information leakage through speculative execution", "Unauthorized access to data through a missing permission check"],
    alternatives: ["An ordinary store modifying instructions through the read-only mapping"],
    hint: "Can computation leave observable traces without writing code?",
    explanation: "Page permissions protect instruction bytes. Access checks protect application data, and microarchitectural leakage needs separate mitigations.",
    diagram: `- **Read-only mapping** → _write attempt_ → blocked
- **Speculative work** → _cache effects_ → possible leakage`
  },
  {
    level: "Advanced",
    prompt: "Why might policy keep two trust domains off sibling hardware threads?",
    correct: ["To reduce exposure through shared CPU resources"],
    alternatives: ["To isolate virtual address spaces without memory protection", "To prevent tenants from sharing mapped files"],
    hint: "Which resources might two hardware threads share?",
    explanation: "Shared execution resources can expose timing effects. Placement can reduce specific exposures without eliminating every side channel.",
    diagram: `- **Sibling threads** → _shared core_ → possible interference
- **Placement rule** → _separate cores_ → less sharing`
  },
  {
    level: "Advanced",
    prompt: "A host cannot enforce the sandbox required by an untrusted TenantVM. Policy allows a separate process as a fallback. What must OresVM verify before running the tenant?",
    correct: ["The fallback must satisfy every required protection. If the host cannot verify that, it must refuse to start the tenant."],
    alternatives: [
      "Starting a separate process is sufficient because the policy names it as a fallback.",
      "The host can start the tenant with fewer permissions while it checks the missing isolation guarantees.",
      "A private thread-pool and separate actor heaps can substitute for the missing sandbox."
    ],
    hint: "A child process has its own address space. What could it still do through an inherited socket?",
    explanation: "Permission to try a fallback is only the first check. Suppose the tenant’s policy also forbids native FFI and requires restricted network access. A new process may isolate memory but still inherit open network connections.\n\nBefore any guest code runs, verify that the fallback enforces the full policy, including those restrictions. If a required guarantee is missing or unknown, reject admission. This is what failing closed means.",
    diagram: `- **Fallback process** → _check inherited access_ → reject unsafe handles
- **Sandbox unavailable** → _fail closed_ → tenant cannot start`,
    example: `| Fallback | Full policy | Decision |
| --- | --- | --- |
| Forbidden | Any | Reject |
| Allowed | Unknown | Reject |
| Allowed | Verified | Admit |`
  },
  {
    level: "Intermediate",
    prompt: "Why should an operator set minimum tenant protections outside the guest program?",
    correct: ["The operator can enforce a common baseline", "Guest changes cannot silently relax host policy"],
    alternatives: ["Every application then receives identical grants", "The host can skip admission checks"],
    hint: "Who controls the policy if the application is compromised?",
    explanation: "External policy keeps enforcement under trusted control while allowing different tenants to receive different grants.",
    diagram: `- **Operator** → _sets minimum_ → host policy
- **Guest request** → _checked against policy_ → bounded authority`
  },
  {
    level: "Easy",
    prompt: "The correctness charter covers representation and construction. Which three pillars complete it?",
    correct: ["Transition", "Capability", "Verification"],
    alternatives: ["Deployment", "Scheduling"],
    hint: "After a value exists, what may change, who may act and what evidence is required?",
    explanation: "Representation and construction define valid starting values. Transitions describe changes, capabilities restrict authority and verification checks the claims.",
    diagram: `- **Data model** → _create valid value_ → representation and construction
- **Authorized action** → _change state_ → capability and transition
- **Safety claim** → _check evidence_ → verification`,
    graphic: "pillar-map"
  },
  {
    level: "Intermediate",
    prompt: "Why retain distinct fnc, mtd and routine contracts in compiler metadata?",
    correct: ["Callers need the applicable execution and effect rules"],
    alternatives: ["The declaration alone fixes the native calling convention on every platform", "Different callable forms always require separate thread-pools"],
    hint: "What must survive when source declarations are lowered?",
    explanation: "The compiler needs semantic information about how a callable may execute even after its source syntax is gone.",
    diagram: `- **Declaration** → _resolve contract_ → execution rules
- **Call site** → _check effects_ → permitted call`
  },
  {
    level: "Intermediate",
    prompt: "Handler A runs on the only guest worker thread and must finish without pausing or blocking. Which helper calls could violate that requirement?",
    correct: ["Waiting for a pending asynchronous read", "Making a blocking filesystem call"],
    alternatives: ["Returning an already available scalar", "Reading an immutable local constant"],
    hint: "Could the helper pause its caller or tie up its worker thread?",
    explanation: "An asynchronous wait can pause A while the worker thread runs task B. A blocking call occupies the worker thread, so B must wait too.",
    diagram: `- **Suspension** → _park caller_ → worker thread may run others
- **Blocking** → _occupy worker thread_ → other work waits`,
    example: `| A waits | Worker thread | Task B |
| --- | --- | --- |
| Suspends | Available | Can run |
| Blocks | Tied up | Must wait |`
  },
  {
    level: "Easy",
    prompt: "In Atto, the Checkout actor passes a callback named requestReceipt to saveOrder. The callback asks the Mail actor to email a receipt. If saveOrder’s invocation contract requires exactly one call to requestReceipt before every successful return, which bugs can the compiler catch by checking that contract?",
    correct: [
      "An early return reports success for an existing order but skips requestReceipt",
      "After a retry, saveOrder calls requestReceipt in the retry branch and again just before returning success"
    ],
    alternatives: [
      "The Mail actor sends the receipt to the wrong email address even though requestReceipt ran once",
      "Two separate successful calls to saveOrder each invoke requestReceipt once for the same order"
    ],
    hint: "Follow one call to saveOrder from start to finish. How many times does it call requestReceipt before reporting success? Where does the Mail actor’s work begin?",
    explanation: "A callback is a function you pass to another function. Its type tells the compiler how to call it. An invocation contract adds a rule about how often it must be called. To prove this contract, the compiler must rule out both zero calls and multiple calls on every path to success, even on branches your tests missed. That proves how often Checkout requests a receipt per successful save. It cannot prove that the Mail actor delivers the email. If Checkout calls it twice for the same order, both calls can satisfy the contract. Preventing duplicate emails across calls needs a separate safeguard, such as tracking which order IDs already have a receipt.",
    diagram: `- **Early success** → _skip the callback_ → contract violated (0 calls)
- **Normal success** → _call requestReceipt once_ → contract satisfied
- **Retry then success** → _call on retry and again at return_ → contract violated (2 calls)`,
    example: `| Scenario | Callback calls | Does the contract hold? |
| --- | --- | --- |
| Early return skips the callback | 0 | No |
| One successful save | 1 | Yes |
| One save calls back twice | 2 | No |
| Two successful saves for one order | 1 per save | Yes, even if two emails arrive |`
  },
  {
    level: "Advanced",
    prompt: "A callback may run at most once and captures a resource. What cleanup paths must exist?",
    correct: ["Release or transfer the capture when invoked", "Release it if cancellation prevents invocation"],
    alternatives: ["Keep a spare handle for a second invocation", "Release the resource before the callback can use it"],
    hint: "Does at most once include zero calls?",
    explanation: "The capture must remain available until invocation or cancellation. Each path must settle ownership once.",
    diagram: `- **Invoked** → _consume capture_ → settled
- **Cancelled first** → _drop capture_ → settled`
  },
  {
    level: "Intermediate",
    prompt: "How can Atto prevent invalid state transitions through correctness by construction and check the state machine with formal methods?",
    correct: ["Require a paid order before shipping, then check whether any sequence of allowed transitions can bypass payment."],
    alternatives: [
      "Store the status in an enum. Listing valid states automatically rules out invalid transitions.",
      "Test one successful payment and shipment. That proves every path through the state machine is safe.",
      "Let any order ship and use a type check afterward to detect an unpaid shipment."
    ],
    hint: "An enum can name Unpaid, Paid and Shipped. What prevents a direct jump from Unpaid to Shipped?",
    explanation: "Types can enforce a rule at the call site. Formal methods can check whether the state machine preserves that rule across every path covered by the model.",
    diagram: `- **Unpaid order** → _confirm payment_ → paid order
- **Paid order** → _authorize shipment_ → shipped order`,
    graphic: "state-map"
  },
  {
    level: "Easy",
    prompt: "In Atto’s proposed Verified Core, a function called halve divides an integer by 2. Its contract says requires n >= 2 and ensures result > 0. After 100 passing tests, what must the Atto compiler still verify?",
    correct: [
      "At each call to halve, the caller supplies an integer of at least 2",
      "For every allowed input, the function returns a positive result"
    ],
    alternatives: [
      "The result must also be positive for halve(1), because 1 is a positive integer",
      "The compiler only needs to check the 100 inputs that passed the tests"
    ],
    hint: "Look at the two clauses in the Atto code. Which one sets a rule for the caller? Which one makes a promise about the result?",
    explanation: "The requires clause sets the caller’s obligation. The ensures clause states what the function must deliver for every allowed input. With integer division, halve(2) returns 1, but dividing 1 by 2 would give 0. The compiler rejects a direct call to halve(1) because it violates requires. Passing 100 tests cannot establish the guarantee for all allowed inputs.",
    diagram: `- **Caller** → _passes 2_ → input meets the requirement
- **Function** → _divides 2 by 2_ → result is positive
- **Caller** → _passes 1_ → compiler rejects the call`
  },
  {
    level: "Advanced",
    prompt: "Which facts should ownership MIR make explicit before backend lowering?",
    correct: ["Where values move", "Where loans are live", "Which exits need cleanup"],
    alternatives: ["Final physical register assignments"],
    hint: "What does a backend need to preserve when translating an early return?",
    explanation: "An intermediate representation records ownership obligations before target-specific instruction and register choices.",
    diagram: `- **Move** → _source consumed_ → prevent reuse
- **Early exit** → _live owners_ → emit cleanup`
  },
  {
    level: "Advanced",
    prompt: "An optimizer rewrites one loop. What would translation validation check?",
    correct: ["Whether the rewritten loop preserves the original loop’s specified behavior"],
    alternatives: ["Whether every future optimizer version is correct", "Whether this output is faster in a benchmark"],
    hint: "Is the claim about one transformation or the entire compiler?",
    explanation: "Translation validation checks a particular input-output pair. A performance result cannot establish semantic equivalence.",
    diagram: `- **Original loop** → _specified behavior_ → reference
- **Rewritten loop** → _compare behavior_ → validation result`
  },
  {
    level: "Advanced",
    prompt: "What should a package proof receipt identify?",
    correct: ["The exact artifact covered", "The obligations checked", "The assumptions used"],
    alternatives: ["The latest release tag without an artifact identity"],
    hint: "Could a reviewer tell which claim applies to which build?",
    explanation: "A receipt connects specific evidence to a particular build. Its scope limits what a consumer may infer.",
    diagram: `- **Artifact** → _bind identity_ → receipt
- **Property** → _record evidence_ → scope of claim`
  },
  {
    level: "Advanced",
    prompt: "A proof relies on a dependency’s upper bound of 100. A new version allows 200. How should the build treat the receipt?",
    correct: ["Recheck proofs that relied on the old bound"],
    alternatives: ["Reuse the receipt because the function signature is unchanged", "Report a concrete out-of-bounds failure without examining any callers"],
    hint: "Which premises might the dependency have supplied?",
    explanation: "A changed dependency can invalidate a premise without changing the package name. Reuse needs evidence that the premise still holds.",
    diagram: `- **Old dependency** → _maximum 100_ → original premise
- **New dependency** → _maximum 200_ → recheck affected proof`
  },
  {
    level: "Intermediate",
    prompt: "In the ML proposal, what does define mesh describe before tensors are placed?",
    correct: ["A logical arrangement of devices"],
    alternatives: ["The numerical values of a tensor", "The sequence of gradient updates"],
    hint: "Where will a placement rule refer to rows or columns of devices?",
    explanation: "A mesh names the topology used for placement. A separate rule decides how tensor values map onto it.",
    diagram: `- **Four devices** → _define mesh_ → 2 × 2 topology
- **Mesh axes** → _placement rule_ → tensor distribution`
  },
  {
    level: "Easy",
    prompt: "A tensor has four rows. Which operation places two rows on each of two GPUs without duplicating any row?",
    correct: ["shard!"],
    alternatives: ["replicate!", "copy!!"],
    hint: "How many elements should each device hold?",
    explanation: "Sharding places parts on different devices. Replication would put the whole tensor on each device.",
    diagram: `- **GPU 1** → _first half_ → rows 1 and 2
- **GPU 2** → _second half_ → rows 3 and 4`,
    example: `| Tensor | GPU 1 | GPU 2 |
| --- | --- | --- |
| Sharded | Rows 1–2 | Rows 3–4 |
| Replicated | Rows 1–4 | Rows 1–4 |`
  },
  {
    level: "Advanced",
    prompt: "A GPU kernel returns control to the host before finishing. What must the tensor owner ensure?",
    correct: ["The buffer remains valid until device use ends", "Conflicting writes wait for the necessary synchronization"],
    alternatives: ["The host frees the buffer as soon as launch returns", "The next kernel reuses the memory immediately"],
    hint: "Which event marks the last actual use of the bytes?",
    explanation: "Device execution can outlive the host call. Ownership must account for asynchronous readers and writers.",
    diagram: `- **Host** → _launch returns_ → GPU may be busy
- **Device** → _completion confirmed_ → safe to release if unused`
  },
  {
    level: "Intermediate",
    prompt: "How can an actor own GPU storage while keeping device memory separate from its heap?",
    correct: ["Hold a tracked capability for the allocation"],
    alternatives: ["Use the device pointer as an actor-relative offset", "Let every copy of a raw pointer release the allocation"],
    hint: "Where are the bytes and where is permission to manage them?",
    explanation: "Ownership can attach to a handle even when the storage lives on a device. Cleanup must respect outstanding device operations.",
    diagram: `- **Actor heap** → _owned handle_ → device allocation
- **Retirement** → _settle device work_ → release allocation`
  },
  {
    level: "Advanced",
    prompt: "Which decisions support distributing an ML job across machines?",
    correct: ["Place work near suitable devices", "Use typed messages to coordinate stages", "Define tensor transfers between hosts"],
    alternatives: ["Pass a process-local tensor pointer as the complete remote payload"],
    hint: "How will the remote device get the bytes it needs?",
    explanation: "Actors can coordinate work across hosts. Data movement still needs a representation and a valid destination allocation.",
    diagram: `- **Host A** → _encode or transfer_ → tensor data
- **Host B** → _placed kernel_ → next stage`
  },
  {
    level: "Intermediate",
    prompt: "What role could MPI play in a supported distributed Atto training job?",
    correct: ["Transport data or perform collectives between ranks"],
    alternatives: ["Decide when to restart an actor", "Enforce Atto ownership rules on local tensor aliases"],
    hint: "Which layer already knows how to exchange data across ranks?",
    explanation: "MPI can supply distributed communication while actor protocols and ownership govern application behavior.",
    diagram: `- **Actors** → _coordinate step_ → local work
- **MPI ranks** → _collective_ → combined result`
  },
  {
    level: "Intermediate",
    prompt: "An Atto ML job needs 12 GiB of data on a GPU at once. The GPU has 8 GiB of free VRAM, the host has 64 GiB of free RAM and the SSD has 1 TiB free. Why might the job still fail?",
    correct: ["The job needs more local GPU memory than is available. Free RAM and SSD space cannot guarantee that allocation."],
    alternatives: [
      "The job fits because the scheduler can add the free capacity of all three tiers together.",
      "Storing the model on SSD removes the need to allocate its active data on the GPU.",
      "Splitting the input batch always solves the problem, even if the model weights alone require 12 GiB of VRAM."
    ],
    hint: "Consider which bytes must be on the GPU simultaneously. Would a larger SSD change that limit?",
    explanation: "Each budget answers a different question. Can the data be stored, can the host prepare it, and can the GPU work on it? The peak demand in each place matters.",
    diagram: `- **Host memory** → _stage 12 GiB_ → fits in 64 GiB
- **GPU memory** → _request 12 GiB_ → exceeds 8 GiB`,
    graphic: "memory-map"
  },
  {
    level: "Advanced",
    prompt: "Why might an MLIR backend keep tensor operations at a high level before lowering them?",
    correct: ["Optimize tensor operations before choosing device instructions", "Reuse target-specific lowering paths"],
    alternatives: ["Fix the final register allocation before tensor fusion", "Use one device instruction sequence for all accelerators"],
    hint: "Which information disappears once an operation becomes individual instructions?",
    explanation: "Multiple representation levels let a compiler optimize mathematical structure before handling device-specific details.",
    diagram: `- **Tensor operations** → _graph optimization_ → revised operations
- **Lowering** → _target selection_ → device code`
  },
  {
    level: "Easy",
    prompt: "Which features together characterize Atto’s target execution and memory model?",
    correct: ["Ahead-of-time guest compilation", "A private heap for each actor and separate logical invocation stacks* for its active receive calls", "Static ownership with compiler-managed cleanup"],
    alternatives: ["A mandatory tracing collector for guest allocations"],
    hint: "Consider code generation, isolation and reclamation separately.",
    explanation: "Atto aims to compile application code before launch and use ownership rules to plan cleanup. A Cart actor keeps its items in its private heap between messages. If it handles two requests at once, each call keeps its own request ID and its own place in the code." + invocationNote,
    diagram: `- **Guest source** → _AOT build_ → compiled code
- **Cart heap** → _stores items_ → state persists between messages
- **Two active receive calls** → _keep separate stacks_ → each retains its own request ID`
  },
  {
    level: "Easy",
    prompt: "The Checkout actor asks the Atto runtime to start a new Payment actor. The application requires an explicitly assigned supervisor, but no supervisor has been assigned to Payment. How should the runtime respond?",
    correct: ["Reject the request before Payment starts because it has no authorized supervisor"],
    alternatives: ["Automatically make Checkout the supervisor because it requested Payment", "Start Payment and wait until its first failure to assign a supervisor"],
    hint: "If Payment fails on its very first instruction, who would be responsible for deciding whether to restart it?",
    explanation: "Checkout requests the new actor. The Atto runtime checks that Payment has exactly one authorized supervisor before it can start. Asking to start Payment does not automatically make Checkout its supervisor. Once a supervisor is assigned, Checkout can try again.",
    diagram: `- **Checkout** → _asks the runtime to start Payment_ → runtime checks supervision
- **No supervisor** → _runtime rejects the request_ → Payment never starts
- **Authorized supervisor** → _runtime records the assignment_ → supervision check passes`
  },
  {
    level: "Easy",
    prompt: "In Atto’s proposed lazy supervision model, a new tenant starts with no actors or supervisors. The application then asks to register Orders as its first top-level supervisor. Who creates the tenant’s root supervisor, and when?",
    correct: ["The Atto runtime creates the root when it handles the request to register Orders, before attaching Orders to the root"],
    alternatives: [
      "The runtime creates the root as soon as the tenant starts, even if the tenant never uses supervision",
      "Orders creates its own parent after it starts supervising actors",
      "The runtime waits until an actor fails for the first time"
    ],
    hint: "Orders needs a parent as soon as it joins the supervision tree. Which event first creates that need?",
    explanation: "Lazy creation means the runtime waits until it needs the root. Here, the first request to register a top-level supervisor triggers creation. The runtime creates one parentless root, attaches Orders beneath it, and reuses that root for later top-level supervisors in the same domain.",
    diagram: `- **Tenant starts** → _no supervision requests yet_ → no root created
- **Register Orders** → _runtime creates the root_ → Orders becomes its child
- **Register Billing** → _runtime reuses the root_ → Billing joins Orders under the same root`
  },
  {
    level: "Easy",
    prompt: "Checkout, Orders, and Payment are three separate actors. Checkout asks Orders to start Payment. Orders is Payment’s supervisor. If Payment fails, who decides whether to restart it?",
    correct: ["Orders, the assigned supervisor"],
    alternatives: ["Checkout, the actor requesting the spawn", "The first monitor to register for Payment"],
    hint: "Separate the caller of spawn from the declared owner.",
    explanation: "Starting an actor and accepting responsibility for its failures are separate operations. The authorized assignment names Orders.",
    diagram: `- **Checkout** → _requests spawn_ → Payment
- **Orders** → _owns supervision_ → Payment`,
    graphic: "spawn-map"
  },
  {
    level: "Intermediate",
    prompt: "Which spawn forms can establish an owner under explicit assignment?",
    correct: ["Name an authorized supervisor", "Use an explicit authorized supervision scope"],
    alternatives: ["Rely on an unstated caller default", "Infer ownership from the destination mailbox"],
    hint: "Where can a reviewer see the intended owner?",
    explanation: "The proposal requires a visible source of supervision authority. Bare spawn cannot silently inherit one.",
    diagram: `- **Named supervisor** → _validate authority_ → owner selected
- **Explicit scope** → _resolve supervisor_ → owner selected`
  },
  {
    level: "Intermediate",
    prompt: "An actor has a monitor, a routing group and a supervisor. Which relationship grants the owning lifecycle role?",
    correct: ["The designated supervisor"],
    alternatives: ["The monitor", "The routing group"],
    hint: "Who may decide a restart instead of only observing it?",
    explanation: "Each running actor has one supervisor. Other relationships can provide visibility or routing without creating competing owners.",
    diagram: `- **Monitor** → _observe failure_ → notification
- **Owner** → _apply policy_ → restart decision`
  },
  {
    level: "Advanced",
    prompt: "Which steps preserve supervision across migration or hot replacement?",
    correct: ["Retain the authorized owner or explicitly approve a compatible change", "Fence stale generation references"],
    alternatives: ["Let the destination’s nearest actor adopt the child implicitly", "Leave both old and new generations authorized"],
    hint: "Who can issue lifecycle decisions after the switch?",
    explanation: "A change of placement or code does not itself grant supervision rights. The handoff must preserve one valid authority.",
    diagram: `- **Current owner** → _validate transition_ → authorized successor state
- **Old generation** → _fence references_ → stale commands rejected`
  },
  {
    level: "Easy",
    prompt: "Which outcomes make JVM and .NET targets useful to the Atto project?",
    correct: ["Access to established library ecosystems", "Feedback from developers using managed runtimes", "Evidence about how Atto contracts map to different runtimes"],
    alternatives: ["Qualification of the native backends based on managed test results"],
    hint: "What can a working bridge demonstrate on its own platform?",
    explanation: "These targets can broaden adoption and expose integration issues. Each backend still needs its own evidence.",
    diagram: `- **JVM target** → _library adapters_ → Java ecosystem
- **.NET target** → _library adapters_ → .NET ecosystem`
  },
  {
    level: "Easy",
    prompt: "Which library ecosystems map directly to the JVM and .NET targets?",
    correct: ["Kotlin/JVM and Scala/JVM libraries for the JVM", "C# and F# assemblies for .NET"],
    alternatives: ["Kotlin/Native binaries as JVM bytecode", "Native C++ object files as .NET assemblies"],
    hint: "Which runtime normally loads each community’s libraries?",
    explanation: "The opportunity comes from shared runtime ecosystems. Native-only libraries need a separate bridge.",
    diagram: `- **JVM** → _managed libraries_ → Java, Kotlin, Scala
- **.NET** → _managed libraries_ → C#, F#`
  },
  {
    level: "Intermediate",
    prompt: "An Atto team meets engineers from Oracle and Microsoft about managed runtimes. What could the team reasonably ask them for?",
    correct: ["Feedback on runtime integration", "Introductions to developer communities", "A discussion about sponsorship options"],
    alternatives: ["Certification of untested backends based on a JVM demo"],
    hint: "Separate possible collaboration from evidence already earned.",
    explanation: "These are potential goals. A partnership, funding commitment or compatibility claim would require independent evidence.",
    diagram: `- **Technical exchange** → _runtime feedback_ → integration ideas
- **Community outreach** → _new contacts_ → possible collaboration`
  },
  {
    level: "Intermediate",
    prompt: "Why test the same managed library both inside an actor and in a host service?",
    correct: ["Check actor-local state and lifetime rules", "Check host-side service integration", "Compare callback behavior across the boundary"],
    alternatives: ["Use one successful host call to certify all actor callback paths"],
    hint: "Which constraints change when an actor owns the call?",
    explanation: "A library that works in the host may retain references or invoke callbacks after an actor retires. Both contexts need coverage.",
    diagram: `- **Host call** → _service lifetime_ → host cleanup
- **Actor call** → _generation lifetime_ → actor cleanup`
  },
  {
    level: "Intermediate",
    prompt: "When can a managed library coexist with Atto’s zero-GC guest objective?",
    correct: ["Foreign objects stay in a bounded managed runtime with explicit lifetime rules at the bridge"],
    alternatives: ["All guest objects rely on the foreign tracing collector", "Foreign references cross the bridge without ownership tracking"],
    hint: "Which heap depends on tracing for reclamation?",
    explanation: "The objective concerns guest reclamation. A managed dependency needs a defined boundary and does not make the whole host collector-free.",
    diagram: `- **Guest values** → _ownership cleanup_ → guest heap
- **Foreign values** → _managed collector_ → foreign heap`
  },
  {
    level: "Advanced",
    prompt: "Before two actors use one mutable foreign object, what must the bridge establish?",
    correct: ["Who owns and releases the object", "Whether concurrent access is safe", "Which actors have authority to use it"],
    alternatives: ["Whether both actors happen to run on the same worker thread during the first call"],
    hint: "Who can write, and who can release the object during a call?",
    explanation: "A foreign handle can bypass local alias checks. The bridge must enforce access, synchronization and lifetime constraints.",
    diagram: `- **Shared object** → _check aliases_ → coordinate access
- **Outstanding calls** → _track lifetime_ → defer release`
  },
  {
    level: "Advanced",
    prompt: "A foreign API blocks and later invokes a callback. Which measures protect the actor runtime?",
    correct: ["Declare the blocking effect", "Run the call on a suitable worker thread", "Check the actor generation before admitting the callback"],
    alternatives: ["Resume the original actor directly from any foreign thread"],
    hint: "Consider both the initial wait and the eventual return path.",
    explanation: "Blocking work can occupy a scheduler thread. A delayed callback can also target an actor that has since restarted.",
    diagram: `- **Blocking call** → _qualified worker thread_ → scheduler stays available
- **Callback** → _validate generation_ → admit or reject`
  },
  {
    level: "Advanced",
    prompt: "A JVM integration test passes for one library version and one profile. What does that result support?",
    correct: ["The exercised behavior for that JVM configuration"],
    alternatives: ["The same library under an untested runtime version", "Every profile of that JVM backend", "Equivalent behavior on the native backend"],
    hint: "Which variables did the test actually cover?",
    explanation: "A result is bounded by its backend, library version, profile and tested contract. Broader claims need corresponding runs.",
    diagram: `- **JVM case** → _observed pass_ → scoped evidence
- **Other profiles** → _separate tests_ → evidence still needed`
  },

  {
    level: "Intermediate",
    prompt: "You port a JVM service to a standalone WebAssembly host. Which checks establish whether the port can run?",
    correct: ["The target supports the language features in use", "The host supplies bindings for required libraries", "The module can run in the chosen host"],
    alternatives: ["The service still runs on the original JVM"],
    hint: "Which assumptions depend on the runtime that loads the program?",
    explanation: "Shared source can target different instruction formats. A Java library call can work on the JVM and still lack a binding in the WebAssembly host.",
    diagram: `- **JVM build** → _resolve Java library_ → JVM binding
- **WebAssembly build** → _check host imports_ → binding required`,
    example: `| Compiler | Target example | Check separately |
| --- | --- | --- |
| atto-source.java | JVM | Java library |
| atto-source.net | .NET | CIL or Native AOT |
| atto-source.rs | Wasm | Host imports |`
  },

  {
    level: "Intermediate",
    prompt: "One guest worker thread is available. A handler suspends on a network reply. Which work can proceed while it waits?",
    correct: ["The host reactor can detect socket readiness", "A Mailman can decode incoming mail", "The worker thread can run another eligible handler"],
    alternatives: ["Two guest handlers can execute simultaneously on that worker thread"],
    hint: "Which work needs a guest worker thread and which runs in host services?",
    explanation: "Suspending frees the worker thread. The network reactor and mailbox services can also make progress independently. Parallel guest handlers require multiple worker threads.",
    diagram: `- **Guest worker thread** → _handler A pauses_ → run eligible B
- **Host reactor** → _reply arrives_ → signal readiness`,
    example: `| Work | One guest worker thread | Multiple guest worker threads |
| --- | --- | --- |
| NIO reactor | Socket I/O | Socket I/O |
| Mailmen | Mailbox I/O | Mailbox I/O |
| Guest code | A pauses, B runs | A and B can run together |`
  },

  {
    level: "Intermediate",
    prompt: "You call choose(alice, bob) with borrowed objects. Inside choose, what changes when the function runs set p <- bob; on a rebind parameter initially pointing to Alice?",
    correct: ["The local name p now refers to Bob"],
    alternatives: ["The caller’s alice now refers to Bob", "Bob’s fields replace Alice’s fields"],
    hint: "Track the caller’s name and the callee’s parameter separately.",
    explanation: "The caller retains ownership. Rebinding redirects the local parameter without copying object contents or granting mutation rights.",
    diagram: `- **Caller** → _after return_ → alice still names Alice
- **Callee** → _after reassignment_ → p names Bob`,
    example: `| Name | Before set | After set |
| --- | --- | --- |
| Caller’s alice | Alice | Alice |
| Local p | Alice | Bob |
| Caller’s bob | Bob | Bob |`
  },

  {
    level: "Intermediate",
    prompt: "What does :: mark in Atto construction calls and function declarations?",
    correct: ["A virtual construction call in Cart::new()", "The start of the function body in fnc square(int x) -> int ::"],
    alternatives: ["An ordinary static member in Point.diagonal(2)", "Each namespace boundary in shop.pricing.total(cart)"],
    hint: "Compare the symbol after a type name with the one after a return type.",
    explanation: "A type can expose compiler-provided construction methods. After a function signature the same punctuation opens the body. Ordinary static members and nested names use dots.",
    diagram: `- **Cart** → _::new()_ → construct an instance
- **Function signature** → _trailing ::_ → begin body`,
    example: `| Context | Atto | Meaning |
| --- | --- | --- |
| Class | ::new | Construct |
| Struct | ::make | Construct |
| After result type | :: | Body starts |
| Static member | . | Select |
| Nested name | . | Select |`
  },
  {
    level: "Intermediate",
    prompt: "In Cart::new() and Point::make(2, 3), what does Atto mean by a virtual construction method?",
    correct: ["The compiler recognizes the operation on the type and applies its construction rules. It can use the same code as ordinary construction."],
    alternatives: [
      "The compiler must generate a separately callable fnc or mtd for every virtual call.",
      "The runtime picks an override from an existing object’s virtual method table.",
      "The programmer must declare a static method named new or make before using this syntax."
    ],
    hint: "Which object could receive an ordinary instance call before the constructor creates it?",
    explanation: "For these calls, think of syntactic sugar. Cart::new() means new Cart(). Point::make(2, 3) means make Point(2, 3). The compiler checks the chosen constructor and its arguments. Your constructor still supplies the initialization logic.\n\nThere is no instance yet to dispatch on. The compiler may emit a helper or inline the work. The syntax alone promises no extra function, method or virtual table entry.",
    diagram: `- **Cart::new()** → _check class constructor_ → new Cart()
- **Point::make(2, 3)** → _check struct construction_ → make Point(2, 3)`,
    example: `| Type | Virtual call | Equivalent |
| --- | --- | --- |
| Class | C::new() | new C() |
| Struct | S::make(x) | make S(x) |`
  },
  {
    level: "Easy",
    prompt: "A function finishes using a temporary list. How does Atto’s memory-management goal differ from tracing garbage collection in Java or .NET?",
    correct: ["A tracing collector follows references at runtime. Atto aims to use ownership and checked borrows to plan when storage can be reclaimed."],
    alternatives: [
      "A tracing collector frees every list as soon as the function that created it returns.",
      "Borrow checking periodically scans the heap for objects that no code can reach.",
      "Atto requires the programmer to free every borrowed list by hand."
    ],
    hint: "What changes if the function returns the list to its caller?",
    explanation: "A tracing collector starts from live references, such as local variables, and follows them to find reachable objects. Unreachable storage can be reclaimed during collection.\n\nIn Atto’s design, the compiler checks who owns the list and whether anyone still borrows it. If the function owns it and no borrow survives, generated cleanup can release it at the end of its lifetime. If the function returns ownership, the caller keeps it alive. The borrow checker verifies safety. Generated code and the runtime reclaim memory.",
    diagram: `- **Tracing collector** → _follow live references_ → find unreachable objects
- **Atto compiler** → _check lifetimes_ → plan cleanup`,
    example: `| Approach | Key question | When? |
| --- | --- | --- |
| Tracing GC | Reachable? | Collection |
| Borrow check | Safe to release? | Compilation |
| Cleanup | Lifetime over? | Execution |`
  },
  {
    level: "Intermediate",
    prompt: "Which Atto compilers could power native Android, iOS and desktop apps?",
    correct: [
      "The Android and iOS plans use atto-source.llvm to compile Atto code ahead of time for each target.",
      "The desktop design includes LLVM, .NET Native AOT and GraalVM Native Image paths.",
      "atto-source.cranelift is a native compiler candidate. Each target still needs compatible linking, runtime integration and tests.",
      "Forge and the native Rust backend are independent options to evaluate. Neither is a required step in the LLVM build."
    ],
    alternatives: [
      "Android and iOS can use the same ARM64 binary because both phones use the same CPU architecture.",
      "Using Kotlin or Swift for the platform UI requires translating every Atto actor into that language."
    ],
    hint: "Two phones both use ARM64. Do they use the same operating system libraries, binary format and packaging tools?",
    explanation: "A compiler builds the app logic. A platform host connects it to the screen, input and app lifecycle. Like a Flutter release build, the Atto design can bundle native code with a platform-specific app.",
    diagram: `- **Atto compiler** → _target a platform_ → native app logic
- **Platform host** → _connect system APIs_ → user interface and lifecycle`,
    graphic: "native-app-map"
  },
  {
    level: "Easy",
    prompt: "You edit an Atto source file and want its type and borrow checks before building or launching. Which command should you run?",
    correct: ["atto check program.atto"],
    alternatives: ["atto run program.atto", "atto format program.atto", "atto test program.atto"],
    hint: "Which command name means verify the source rather than run, rewrite or execute tests for it?",
    explanation: "atto check program.atto runs the compiler’s own fast type and borrow checks on the normal compilation path. It does not launch the program. atto run executes the app, atto format rewrites source, and atto test runs a test harness.",
    diagram: `- **Edited source** → _run compiler checks_ → atto check
- **Run or rewrite** → _separate command_ → launch or format`,
    example: `| Goal | Command |
| --- | --- |
| Check source | atto check |
| Build artifact | atto build |
| Run app | atto run |
| Format source | atto format |`
  },
  {
    level: "Easy",
    prompt: "In the Atto Play browser playground, what happens when you compile and execute a supported program?",
    correct: ["A browser-hosted Rust compiler built for WebAssembly emits a separate guest Wasm module.", "The emitted guest module runs in a disposable browser worker thread, not on the page’s main thread.", "Network and storage access still require explicitly mediated browser capabilities."],
    alternatives: ["A server machine compiles the source with LLVM before sending the result to the browser."],
    hint: "Separate the compiler worker thread, the emitted guest module and the browser APIs the guest may request.",
    explanation: "Atto Play ships a Rust compiler compiled to WebAssembly. It runs inside a browser worker thread and emits a separate guest Wasm module that runs in another disposable worker thread. No server compiles the source, and browser services remain mediated capabilities. A successful compile alone does not prove guest behavior.",
    diagram: `- **Source text** → _compiler worker thread_ → guest Wasm module
- **Guest Wasm module** → _runner worker thread_ → observed result
- **Browser API** → _capability check_ → allowed or denied`,
    example: `| Layer | Role |
| --- | --- |
| Compiler worker thread | Runs Rust compiler as Wasm |
| Runner worker thread | Executes emitted guest module |
| Browser capability | Mediates fetch or storage |`
  },
  {
    level: "Easy",
    prompt: "An API returns Option<int> for a missing optional limit and Result<Config, Error> for malformed configuration. Which descriptions fit Atto’s proposed standard library?",
    correct: ["Option represents absence where absence is allowed.", "Result carries a recoverable failure and its error value.", "Portable library contracts define behavior while target adapters supply platform services."],
    alternatives: ["Malformed configuration should become an absent value so callers cannot distinguish it from a missing key."],
    hint: "Separate absence from recoverable failure, and portable contracts from platform adapters.",
    explanation: "The standard-library proposal distinguishes Option-style absence from Result-style recoverable failure. A missing optional limit can be absent, while malformed configuration is an error with a cause. Portable core contracts define values and algorithms; target adapters supply platform-dependent I/O and capabilities.",
    diagram: `- **Optional key** → _not present_ → Option absence
- **Malformed config** → _cannot decode_ → Result error
- **Host file or socket** → _target adapter_ → capability required`,
    example: `| Situation | Intended result |
| --- | --- |
| Optional limit missing | Absence |
| Configuration invalid | Recoverable error |
| Browser storage needed | Explicit capability |`
  },
  {
    level: "Easy",
    prompt: "A team considers targeting the proposed AttoAssembly project. Which statements describe that project?",
    correct: ["It is a portable, versioned low-level binary instruction format with explicit ownership and capability contracts.", "It requires ahead-of-time compiled execution and keeps standard WebAssembly as an independent target.", "It is an optional, experimental target rather than a mandatory shared IR or a production guarantee."],
    alternatives: ["It runs modules in an interpreter with tracing garbage collection for actor heaps."],
    hint: "Is AttoAssembly mandatory, interpreted, or optional and ahead of time?",
    explanation: "AttoAssembly is a proposed portable low-level format for the Atto and OresVM ecosystem. Its objectives require AOT execution, prohibit interpreters, disallow tracing GC, and keep standard WebAssembly independently supported. It is an optional target, not a mandatory shared IR, and the project claims no production readiness or security guarantee.",
    diagram: `- **Atto source** → _optional target_ → AttoAssembly module
- **AttoAssembly module** → _AOT compiler_ → native binary
- **Standard Wasm** → _separate target_ → independent support`,
    example: `| Property | AttoAssembly proposal |
| --- | --- |
| Execution | Ahead-of-time compiled |
| GC | No tracing GC |
| Role | Optional target |`
  },
  {
    level: "Intermediate",
    prompt: "A pull request reports green CI for an Atto backend, but the jobs only ran host unit tests and the guest runs report no executed steps. What can you conclude?",
    correct: ["The host tests ran, but compiled guest behavior on that backend is not verified.", "A zero-step job is not executed, not a test pass.", "Backend claims need exact-head compiled guest runs with positive and negative cases."],
    alternatives: ["Passing host unit tests proves compiled guest programs work on every supported target."],
    hint: "Distinguish host tests, compiler acceptance and executed guest runs.",
    explanation: "The organization’s evidence policy separates host tests from compiled guest execution. A job with an empty step list is not executed, so it cannot support a backend claim. Claims need an exact source head, target, toolchain and executed positive and negative guest fixtures.",
    diagram: `- **Host unit test** → _host binary only_ → host evidence
- **Zero-step CI job** → _no steps executed_ → not executed
- **Backend claim** → _compiled guest fixtures_ → exact-head evidence`,
    example: `| Evidence | What it can establish |
| --- | --- |
| Host unit test | Host code behavior |
| Empty CI step list | Not executed |
| Compiled guest test | Scoped backend behavior |`
  },
  {
    level: "Intermediate",
    prompt: "A request scope is configured to cancel siblings on first failure. It starts two child tasks; one child fails while its sibling is still waiting for a network reply. What must happen before the scope reports completion?",
    correct: ["Stop admitting new child work and propagate cancellation to the sibling.", "Wait for owned children and required cleanup to reach a defined terminal state.", "Preserve the original failure while recording the sibling’s cancellation outcome."],
    alternatives: ["Return the first failure immediately and let the sibling continue in the background."],
    hint: "What does the scope own while one child fails and the other is still waiting?",
    explanation: "The structured-concurrency proposal lets a scope define an explicit failure aggregation policy. With cancel-siblings selected, cancellation propagates to the sibling, and scope exit waits for owned children and required cleanup to settle. Report the original failure alongside the sibling’s terminal outcome.",
    diagram: `- **Scope failure** → _stop admitting work_ → cancel children
- **Owned children** → _join and clean up_ → terminal state
- **Scope exit** → _after settlement_ → report outcomes`,
    example: `| Stage | Required outcome |
| --- | --- |
| Failure | Original error preserved |
| Cancellation | Propagated to children |
| Scope exit | Cleanup settled |`
  },
  {
    level: "Intermediate",
    prompt: "An order pipeline uses three bounded mailboxes, each holding at most 100 messages. Which conditions are still needed to bound total in-flight work and handle overload?",
    correct: ["Charge both message count and payload bytes.", "Account for reservations, in-service work, waiters and retries.", "Return explicit outcomes and ownership rules for rejected sends."],
    alternatives: ["The per-mailbox count limits alone guarantee bounded total memory across the pipeline."],
    hint: "What consumes memory or keeps work alive besides the messages currently queued?",
    explanation: "A message-count limit does not bound payload bytes, work accepted elsewhere in the pipeline, waiters or retries. The backpressure proposal uses count and byte ledgers, accounts for reservations and in-service work, propagates capacity, and defines explicit rejection outcomes and payload ownership.",
    diagram: `- **Producer** → _reserve count and bytes_ → admission decision
- **Accepted message** → _charge until settlement_ → bounded in-flight work
- **Rejected send** → _return outcome_ → define payload owner`,
    example: `| Pressure point | Must be bounded or explicit |
| --- | --- |
| Queue | Message count and bytes |
| In-flight work | Reservations and service |
| Rejection | Outcome and ownership |`
  },
  {
    level: "Intermediate",
    prompt: "An order request slows down after crossing three actors. Each handler’s execution time looks short, but the end-to-end trace is still slow. What should actor telemetry distinguish?",
    correct: ["Queue residence in mailboxes from handler execution and dependency waits.", "Correlation and causation across the operation’s messages and tasks.", "A logical actor identity and activation generation when restarts may reuse an instance ID."],
    alternatives: ["Only process-wide CPU usage, since per-actor detail cannot explain queue wait."],
    hint: "What happens between handlers, and which identity survives reuse of an instance ID?",
    explanation: "An operation can spend most of its time waiting in queues or on dependencies while each handler runs briefly. The observability proposal traces admission, dispatch, suspension and completion; propagates correlation and causation IDs; and distinguishes logical actor identity from activation generation. Metrics need bounded cardinality and should not log payloads by default.",
    diagram: `- **Message offered** → _mailbox wait_ → queue residence
- **Handler dispatched** → _execution measured_ → service time
- **Restart** → _new generation_ → distinct trace identity`,
    example: `| Observation | Distinguishes |
| --- | --- |
| Admission and dispatch | Queue wait from execution |
| Correlation and causation | One operation across actors |
| Generation | A replacement actor |`
  },
  {
    level: "Intermediate",
    prompt: "An order actor commits OrderPlaced to its event log. The read-model projector has not processed it yet when a query arrives. What should the service do under Atto’s proposed durable event design?",
    correct: ["Treat the projection as possibly stale and expose its applied stream position.", "Return a defined stale or not-ready result, or use an authorized current-state path when fresh reads are required.", "Keep the committed event as the authority and make projection replay idempotent."],
    alternatives: ["Report the read model as current because the write already committed successfully."],
    hint: "Can a committed event be ahead of a read projection, and how can a query know?",
    explanation: "Command commit and projection freshness are separate concerns. An event can be committed while a read model still lags. Expose the projection’s applied position, return a defined stale or not-ready outcome or use an authorized current-state path when freshness is required, and keep replay idempotent from the committed event history.",
    diagram: `- **Command** → _commit event_ → durable history
- **Projector** → _apply event_ → read model
- **Query** → _check position_ → fresh or stale outcome`,
    example: `| Object | Authoritative for |
| --- | --- |
| Event stream | Committed state changes |
| Read projection | Query view, possibly stale |
| Query contract | Freshness or stale result |`
  },
  {
    level: "Intermediate",
    prompt: "A generic macro expands a small source file into millions of nodes and tries to read the current system clock. What should Atto’s compile-time proposal require?",
    correct: ["Bound expansion steps, recursion, allocation and generated output.", "Reject undeclared ambient inputs such as the system clock so builds remain reproducible.", "Type- and ownership-check generated code through the normal compiler checks."],
    alternatives: ["Allow the expansion because AOT compilation has no runtime cost."],
    hint: "What limits compiler work, what makes builds reproducible, and who checks generated code?",
    explanation: "Compile-time evaluation and macro expansion are bounded compiler work. The proposal requires budgets for depth, steps, allocation and output; deterministic declared inputs instead of ambient time or randomness; and ordinary type, ownership and effect checks on generated code.",
    diagram: `- **Generic or macro** → _bounded expansion_ → generated code
- **Compile-time input** → _declared only_ → reproducible build
- **Generated code** → _normal type checks_ → accepted or diagnostic`,
    example: `| Boundary | Required rule |
| --- | --- |
| Expansion | Steps, depth and output budget |
| Inputs | Declared and reproducible |
| Generated code | Normal semantic checks |`
  },
];

const $ = id => document.getElementById(id);
let i = 0;
const history = new Map();

function current() {
  if (!history.has(i)) {
    const {correct, alternatives} = questions[i];
    const choices = shuffle([...correct, ...alternatives]);
    history.set(i, {choices, selected: [], graded: false, hint: false, explanation: false});
  }
  return history.get(i);
}

function saveView() {
  const state = current();
  state.selected = [...$("options").querySelectorAll("input:checked")].map(x => state.choices[x.value]);
  state.hint = $("hint-box").open;
  state.explanation = $("explanation-box").open;
}

function shuffle(a){for(let j=a.length-1;j>0;j--){const k=Math.floor(Math.random()*(j+1));[a[j],a[k]]=[a[k],a[j]];}return a;}
const difficultyLabels={Easy:"Easy / Fundamentals",Intermediate:"Medium / Intermediate",Advanced:"Hard / Advanced / Difficult"};
const difficultyOrder=['Easy','Intermediate','Advanced'];
function shuffleQuestions() {
  const tiers = difficultyOrder.map(level => shuffle(questions.filter(q => q.level === level)));
  questions.splice(0, questions.length, ...tiers.flat());
}
shuffleQuestions();

// Render known language constructs as inline code, without parsing HTML.
function formatCode(node,text){
 const pattern=/(?:\.atto\.pkg\.toml|\.atto\.toml|\.atto\.cli\.toml\b|\.oreslangc\.cfg\.toml\b|\b(?:Cart::new\(\)|Point::make\(2, 3\)|new Cart\(\)|make Point\(2, 3\)|self\.take_init\(\)|await spawn)|\b(?:fnc|mtd|schedule|resources|init)\b|use (?:namespace billing|default namespace);|(?:invoice|tax|notes)\.atto\b|\bpackage\.json\b|\bCargo\.toml\b|\bgo\.mod\b|\b(?:checkpoint|fork|migrate|copy|shard|replicate)!!?|\bdefine serial actor\b|\bsuspends fnc\b|\b(?:atto build|atto run|atto format|atto check|atto test|atto doctor|atto toolchain|attoc|atto-format|rebind|atto-source\.mini|actor-supervisor)\b|(?<![\w.])\.(?:attoi|attoh|atto\.h|atto|ores)\b|\b(?:set\s+[A-Za-z_]\w*\s*(?:<-|=)\s*[A-Za-z_]\w*;|rebind\s+[A-Za-z_]\w*\s*=\s*[A-Za-z_]\w*;)|\borders\.(?:send_async|try_send)\(order\)|\b(?:requestReceipt|saveOrder|requires n >= 2|ensures result > 0|halve\([12]\)|do nb|JoinHandle|tokio::spawn|send_async|try_send|take_init|actor_id|failure_epoch|DeepCopyable|Copyable|Sendable|Serializable|TenantWire|E_COPY_SHALLOW_ALIAS|PoolSize|TenantVM|TenantAdmission|ActorRef|Channel|Mailman|ActorGroup|Topic|Subscription|CONTROL|SocketBroker)\b)/g;
 node.replaceChildren();let offset=0;
 for(const match of text.matchAll(pattern)){
  node.append(document.createTextNode(text.slice(offset,match.index)));
  const code=document.createElement("code");code.textContent=match[0];node.append(code);offset=match.index+match[0].length;
 }
 node.append(document.createTextNode(text.slice(offset)));
}


const hintSamples=[
 [/^How do packages, namespaces/, "// shop/.atto.toml is the app manifest\n\n// shop/invoice.atto\nuse namespace billing;\ndefine module Invoices as\n  // Invoice declarations\nend\n\n// shop/tax.atto\nuse namespace billing;\ndefine module Taxes as\n  // Tax declarations\nend\n\n// shop/notes.atto\n// No namespace header"],
 [/^You start an Atto actor named JobRunner/, "// Proposed options on a spawn request\nawait spawn JobRunner() with {\n  schedule {\n    max_parallelism = 2;\n  }\n  resources {\n    mailbox_capacity = 100;\n  }\n  init {\n    seed = 42;\n  }\n};"],
 [/^In Cart::new/, "val cart = Cart::new();\nval p = Point::make(2, 3);"],
 [/^In Atto’s proposed Verified Core, a function called halve/, "fnc halve(int n) -> int\n    requires n >= 2\n    ensures result > 0\n{\n    return n / 2;\n}"],
 [/^What does ::/, "// Atto examples\nval cart = Cart::new();\nval p = Point::make(2, 3);\nval d = Point.diagonal(2);\n\nfnc square(int x) -> int ::\n  return x * x\nend\n\n// Atto\nshop.pricing.total(cart);\n\n// Rust\nshop::pricing::total(cart);"],
 [/^You call choose/, "fnc choose(rebind Person p, Person bob): int {\n    set p <- bob;\n    return p.value;\n}\n// choose(alice, bob)"],
 [/What does copy!!/, "let original = new Parcel();\nlet detached = copy!! original;\n// How are the two values related?"],
 [/What does copy!(?!\!)/, "val source = new Point();\nval copied = copy! source;\n// How are the two values related?"],
 [/What does rebind/, "fnc choose(rebind Person p, Person bob, bool change): int {\n    if change do\n        set p <- bob;\n    fi\n    return p.value;\n}"],
 [/define serial actor/, "define serial actor Counter\n    // Message handlers go here.\nend"]
];
function renderHintSample(question){
 const pre=$("hint-code"),code=pre.querySelector("code"),sample=hintSamples.find(([pattern])=>pattern.test(question))?.[1];
 pre.hidden=!sample;code.replaceChildren();if(!sample)return;
 const tokens=/(\/\/[^\n]*|\b(?:let|val|new|use|namespace|module|as|with|await|spawn|schedule|resources|init|fnc|requires|ensures|if|do|fi|return|set|rebind|define|serial|actor|end)\b|\bcopy!!?|\b\d+\b|\b(?:JobRunner|Invoices|Taxes|Cart|Person|Counter|Parcel|Point|int|bool)\b)/g;
 let offset=0;for(const m of sample.matchAll(tokens)){
 code.append(document.createTextNode(sample.slice(offset,m.index)));
 const span=document.createElement("span");span.className=m[0].startsWith("//")?"syntax-comment":/^\d/.test(m[0])?"syntax-number":/^[A-Z]/.test(m[0])?"syntax-type":"syntax-keyword";span.textContent=m[0];code.append(span);offset=m.index+m[0].length;
 }code.append(document.createTextNode(sample.slice(offset)));
}

// Only the authored Markdown list, bold label and emphasis are supported.
// Keep all content as text, including Atto operators such as "<-".
function renderDiagram(id, markdown, reveal) {
  const list = $(id);
  list.replaceChildren();
  for (const line of markdown.split("\n")) {
    const [, source, step, result] = line.match(/^- \*\*(.+?)\*\* → _(.+?)_ → (.+)$/);
    const row = document.createElement("li");
    for (const [tag, value] of [["strong", source], ["em", step], ["span", reveal ? result : "?"]]) {
      if (row.childElementCount) row.append(" → ");
      const cell = document.createElement(tag);
      cell.textContent = value;
      if (!reveal && tag === "span") cell.setAttribute("aria-label", "Predict the outcome");
      row.append(cell);
    }
    list.append(row);
  }
}

// Each lane starts with its label. Empty strings keep time aligned across lanes.
function renderMarbles(marbles) {
  $("marble-diagram")?.remove();
  if (!marbles) return;
  const table = document.createElement("table");
  table.id = "marble-diagram";
  table.createCaption().textContent = marbles.title;
  const header = table.createTHead().insertRow();
  marbles.lanes[0].forEach((_, step) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = step ? String(step) : "Time →";
    header.append(th);
  });
  const body = table.createTBody();
  for (const [label, ...events] of marbles.lanes) {
    const row = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    row.append(th);
    for (const event of events) {
      const cell = row.insertCell();
      if (event) {
        const mark = document.createElement("span");
        mark.textContent = event;
        cell.append(mark);
      }
    }
  }
  $("explanation").after(table);
}

function renderMarkdownDiagram(markdown){
 const pre=$("text-diagram");
 $("placement-tables")?.remove();
 $("supervision-tree")?.remove();
 if(markdown?.startsWith("- ")){

  const root=document.createElement("ul");
  root.id="supervision-tree";
  root.setAttribute("aria-label", questions[i].treeLabel || "Example supervision tree");
  const levels=[root];
  for(const line of markdown.split("\n")){
   const depth=line.indexOf("- ")/2;
   if(depth>=levels.length){
    const children=document.createElement("ul");
    levels[depth-1].lastElementChild.append(children);
    levels.push(children);
   }
   levels.length=depth+1;
   const item=document.createElement("li"),label=document.createElement("span");
   label.textContent=line.trim().slice(2);
   item.append(label);
   levels[depth].append(item);
  }
  pre.after(root);
  return;
 }
 if(!markdown?.startsWith("| "))return;

 const figure=document.createElement("figure");
 figure.id="placement-tables";
 for(const block of markdown.split("\n\n")){
  const table=document.createElement("table");
  const [head,,...rows]=block.split("\n");
  for(const line of [head,...rows]){
   const row=table.insertRow();
   line.slice(1,-1).split("|").forEach((value,index)=>{
    const cell=document.createElement(line===head||index===0?"th":"td");
    if(line===head)cell.scope="col";
    else if(index===0)cell.scope="row";
    cell.textContent=value.trim();
    if (cell.tagName === "TD") {
      cell.className = index === 1 ? "purple" : "green";
      if (["Must wait", "Conflict", "No", "Reject"].includes(cell.textContent)) cell.className = "conflict";
    }
    row.append(cell);
   });
  }
  table.setAttribute("aria-label",table.rows[0].cells[0].textContent);
  figure.append(table);
 }
 pre.after(figure);
}
function show() {
  const state = current();
  const {prompt, level, correct, hint, figure} = questions[i];
  $("progress").textContent = "Question " + (i + 1) + " of " + questions.length;
  $("bar").max = questions.length;
  $("bar").value = [...history.values()].filter(s => s.graded).length;
  formatCode($("question"), prompt);
  const label = document.createElement("span");
  label.className = "level-" + level.toLowerCase();
  label.textContent = difficultyLabels[level];
  $("difficulty").replaceChildren("Level: ", label);
  $("hint").hidden = correct.length > 1;
  $("hint").textContent = correct.length > 1 ? "" : "Select one answer.";
  formatCode($("clue"), hint);
  renderHintSample(prompt);
  renderDiagram("hint-diagram", questions[i].diagram, false);
  $("hint-box").open = state.hint;
  $("actor-diagram").hidden = figure !== "actor";
  $("rebind-diagram").hidden = figure !== "rebind";
  for (const id of ["tenant-security-diagram", "pillar-map", "spawn-map", "tenant-process", "loading-map", "guest-host-map", "infra-map", "state-map", "memory-map", "native-app-map"]) {
    $(id).hidden = questions[i].graphic !== id;
  }
  renderMarbles(null);
  renderMarkdownDiagram(null);
  $("explanation").replaceChildren();
  $("text-diagram").replaceChildren();
  $("explanation-box").hidden = true;
  const field = $("options");
  field.replaceChildren();
  const legend = document.createElement("legend");
  legend.textContent = "Choose your answer";
  if (correct.length > 1) {
    const note = document.createElement("span");
    note.textContent = "Select all that apply.";
    legend.append(" ", note);
  }
  field.append(legend);
  for (const [n, option] of state.choices.entries()) {
    const label = document.createElement("label"), input = document.createElement("input");
    input.type = correct.length > 1 ? "checkbox" : "radio";
    input.name = "answer";
    input.value = n;
    input.checked = state.selected.includes(option);
    const choice = document.createElement("span");
    choice.className = "choice-text";
    formatCode(choice, option);
    label.append(input, choice);
    field.append(label);
  }
  $("feedback").textContent = "";
  $("feedback").className = "";
  $("check").disabled = false;
  $("edit").hidden = true;
  $("next").hidden = true;
  $("back").disabled = i === 0;
  if (state.graded) renderFeedback();
  $("explanation-box").open = state.explanation;
  $("question").focus();
}

function renderFeedback() {
  const {choices, selected} = current();
  const {correct, explanation, diagram} = questions[i];
  const hits = selected.filter(choice => correct.includes(choice)).length;
  const wrong = selected.length - hits;
  const missing = correct.length - hits;
  const ok = !wrong && !missing;
  const feedback = $("feedback");
  feedback.className = ok ? "feedback-correct" : hits ? "feedback-partial" : "feedback-wrong";
  feedback.textContent = ok ? "Correct!" :
    (hits ? "Not quite. " : "Incorrect. ") +
    hits + " of " + correct.length + " correct choices selected. " + wrong + " incorrect, " + missing + " missed.";

  for (const input of $("options").querySelectorAll("input")) {
    input.disabled = true;
    const right = correct.includes(choices[input.value]);
    if (!right && !input.checked) continue;
    const marker = document.createElement("span");
    marker.className = right ? (input.checked ? "right" : "missed") : "wrong";
    marker.textContent = right ? (input.checked ? "Correct choice" : "Missed correct choice") : "Incorrect choice";
    input.parentElement.classList.add("choice-" + marker.className);
    input.parentElement.append(marker);
  }
  formatCode($("explanation"), explanation);
  renderDiagram("text-diagram", diagram, true);
  renderMarbles(questions[i].marbles);
  renderMarkdownDiagram(questions[i].example);
  $("bar").value = [...history.values()].filter(s => s.graded).length;
  $("check").disabled = true;
  $("edit").hidden = false;
  $("explanation-box").hidden = false;
  $("next").hidden = false;
  $("next").textContent = i === questions.length - 1 ? "See results" : "Next question";
}

$("check").addEventListener("click", () => {
  const state = current();
  if (state.graded) return;
  saveView();
  if (!state.selected.length) {
    $("feedback").textContent = "Choose an answer first.";
    return;
  }
  state.graded = true;
  renderFeedback();
});

$("edit").addEventListener("click", () => {
  const state = current();
  if (!state.graded) return;
  saveView();
  state.graded = false;
  state.explanation = false;
  show();
});

$("back").addEventListener("click", () => {
  if (i === 0) return;
  saveView();
  i--;
  show();
});

$("next").addEventListener("click", () => {
  if (!current().graded) return;
  saveView();
  if (++i < questions.length) return show();
  const score = questions.filter(({correct}, index) => {
    const {selected} = history.get(index);
    return selected.length === correct.length && correct.every(choice => selected.includes(choice));
  }).length;
  $("game").hidden = true;
  $("result").hidden = false;
  $("score").textContent = score + " / " + questions.length + " (" + Math.round(score / questions.length * 100) + "%)";
  $("score").focus();
});

$("retry").addEventListener("click", () => {
  i = 0;
  history.clear();
  shuffleQuestions();
  $("result").hidden = true;
  $("welcome").hidden = false;
  $("start").focus();
});

$("start").addEventListener("click", () => {
  $("welcome").hidden = true;
  $("game").hidden = false;
  show();
});
