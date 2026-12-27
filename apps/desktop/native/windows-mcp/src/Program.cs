using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Oaos.WindowsMcp;

internal static class Program
{
    private static int Main()
    {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { NewLine = "\n" });
        int com = Com.CoInitializeEx(0, 0);
        if (com < 0)
        {
            Console.Error.WriteLine("Windows could not start desktop automation. Restart OpenAdminOS.");
            return 1;
        }

        try
        {
            var incoming = new BlockingCollection<string>(16);
            new Thread(() => ReadInput(incoming)) { IsBackground = true, Name = "Windows MCP stdin" }.Start();
            Protocol? protocol = null;
            protocol = new Protocol(() => incoming.TryTake(out string? line, Timeout.Infinite) ? line : null, Console.Out, hello =>
            {
                WatchParent(hello.ParentPid);
                return new Desktop(hello, protocol!.Event);
            });
            protocol.Run();
            return 0;
        }
        catch (IOException)
        {
            return 0; // A closed parent pipe ends the session.
        }
        finally { Com.CoUninitialize(); }
    }

    private static void ReadInput(BlockingCollection<string> incoming)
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
        Environment.Exit(0); // End the session even when a native provider call is hung.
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
