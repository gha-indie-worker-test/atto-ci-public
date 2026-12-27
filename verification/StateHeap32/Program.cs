VmActorHeapModelTests.Run(); AttoActorStateHeapTests.Run(); AttoActorStateUpgradeV1Tests.Run();
Console.WriteLine($"STATE_HEAP_PASS pointer={IntPtr.Size * 8} arch={System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture} aot={!System.Runtime.CompilerServices.RuntimeFeature.IsDynamicCodeSupported}");
