using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Oaos.WindowsMcp;

internal static class Program
{
    private static int Main(string[] args)
    {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { NewLine = "\n" });
        CliOptions options;
        try { options = CliOptions.Parse(args, Environment.GetEnvironmentVariable); }
        catch (ArgumentException error)
        {
            Console.Error.WriteLine(error.Message);
            Console.Error.WriteLine(CliOptions.Usage);
            return 2;
        }
        if (options.ShowHelp || options.ShowVersion)
        {
            Console.WriteLine(options.ShowHelp ? CliOptions.Usage : $"{CliOptions.Name} {CliOptions.Version}");
            Console.Out.Flush();
            return 0;
        }

        if (!options.RequireHost)
        {
            try { new AuditLog(options.AuditLogPath!).Open().Dispose(); }
            catch (Exception)
            {
                Console.Error.WriteLine(AuditLog.Unavailable().Message);
                return 2;
            }
        }

        int com = Com.CoInitializeEx(0, 0);
        if (com < 0)
        {
            Console.Error.WriteLine("Windows could not start desktop automation. Restart OpenAdminOS.");
            return 1;
        }

        try
        {
            var incoming = new BlockingCollection<string>(16);
            new Thread(() => ReadInput(incoming, options.RequireHost)) { IsBackground = true, Name = "Windows MCP stdin" }.Start();
            using var requests = incoming.GetConsumingEnumerable().GetEnumerator();
            Protocol? protocol = null;
            protocol = new Protocol(() => requests.MoveNext() ? requests.Current : null, Console.Out, hello =>
            {
                if (hello.ParentPid > 0) WatchParent(hello.ParentPid);
                return new Desktop(hello, protocol!.Event);
            }, options);
            protocol.Run();
            return 0;
        }
        catch (IOException)
        {
            return 0; // A closed parent pipe ends the session.
        }
        finally { Com.CoUninitialize(); }
    }

    private static void ReadInput(BlockingCollection<string> incoming, bool requireHost)
    {
        try
        {
            while (Protocol.ReadLine(Console.In) is { } line)
            {
                if (!incoming.TryAdd(line))
                {
                    Console.Error.WriteLine("Too many desktop helper requests are queued. Start a new session and send one request at a time.");
                    Environment.Exit(1);
                }
            }
        }
        catch (IOException) { }
        if (!requireHost)
        {
            incoming.CompleteAdding();
            // Drain complete requests at EOF while still bounding a hung native provider call.
            Thread.Sleep(2000);
        }
        Environment.Exit(0);
    }

    private static void WatchParent(int pid)
    {
        Process parent;
        try
        {
            parent = Process.GetProcessById(pid);
            _ = parent.Handle; // Hold a handle to this process instance across PID reuse.
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            throw new Refusal("not-allowed", "The parent process is unavailable. Restart OpenAdminOS.");
        }

        new Thread(() =>
        {
            using (parent)
            {
                while (!parent.WaitForExit(250)) { }
                Environment.Exit(0);
            }
        }) { IsBackground = true, Name = "Windows MCP parent watch" }.Start();
    }
}
