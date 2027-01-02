// Durable keyed actors, with the process killed at random moments. It restarts
// itself many times, so it is a program of its own that starts quickly.
// Arguments: [kills [seed]], or --deploy IMAGES (see ci/test-durable-deploy.sh)
if (args is [AttoDurableKeyedActorsChecks.ChildFlag, var file, var log, var messages, var versions])
    AttoDurableKeyedActorsChecks.Child(file, log, int.Parse(messages), versions);
else if (args is ["--deploy", var images])
    AttoDurableKeyedActorsChecks.Deploy(images);
else
    AttoDurableKeyedActorsChecks.Run(kills: args.Length > 0 ? int.Parse(args[0]) : 20,
        seed: args.Length > 1 ? int.Parse(args[1]) : Environment.TickCount);
