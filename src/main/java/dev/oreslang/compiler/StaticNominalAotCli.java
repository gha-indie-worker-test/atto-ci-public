package dev.oreslang.compiler;

import java.nio.file.Path;

/** Offline entrypoint for the closed, synchronous nominal AOT profile. */
public final class StaticNominalAotCli {
    private StaticNominalAotCli() { }

    public static void main(String[] args) throws Exception {
        if (args.length != 2) {
            throw new IllegalArgumentException("usage: StaticNominalAotCli ENTRY.atto CLASS_DIRECTORY");
        }
        var generated = StaticNominalAotCompiler.compileExecutable(
                Path.of(args[0]), System.getenv(), Path.of(args[1]));
        System.out.println(generated.binaryName());
    }
}
