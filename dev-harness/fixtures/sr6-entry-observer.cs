// Fixture only. The test service sees a private SystemRoot. Forward its real
// PowerShell calls and alter only the selected worker's final identity query.
using System;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

internal static class EntryObserver {
    private static int Main(string[] args) {
        string root = Environment.GetEnvironmentVariable("SR6_REAL_WINDOWS");
        string directory = Environment.GetEnvironmentVariable("SR6_ENTRY_SCENE");
        if (String.IsNullOrEmpty(root) || String.IsNullOrEmpty(directory)) return 121;
        string script = args.Length == 4 && args[0] == "-NoProfile" && args[1] == "-NonInteractive" && args[2] == "-Command" ? args[3] : "";
        var pid = Regex.Match(script, @"try \{ \$p = Get-Process -Id ([1-9][0-9]*) \} catch");
        if (pid.Success && script.Contains("creationFileTime=") && script.Contains("NoProcessFoundForGivenId")) {
            string id = pid.Groups[1].Value;
            string control = Path.Combine(directory, "fault.txt");
            string mode = File.Exists(control) ? File.ReadAllText(control) : "";
            if (mode == "no-creation " + id || mode == "unavailable " + id) {
                File.AppendAllText(Path.Combine(directory, "observer.tsv"), id + "\t" + mode.Split(' ')[0] + "\n");
                if (mode.StartsWith("no-creation", StringComparison.Ordinal)) {
                    Console.WriteLine("{\"exists\":true,\"pid\":" + id + "}");
                    return 0;
                }
                Console.Error.WriteLine("fixture: selected process identity query unavailable");
                return 5;
            }
            File.AppendAllText(Path.Combine(directory, "observer.tsv"), id + "\tforwarded\n");
        }
        // Preserve the raw arguments (including multiline scripts and quotes)
        // and both output streams when forwarding.
        string raw = Environment.CommandLine.TrimStart();
        int end = raw[0] == '"' ? raw.IndexOf('"', 1) + 1 : raw.IndexOf(' ');
        var info = new ProcessStartInfo(Path.Combine(root, @"System32\WindowsPowerShell\v1.0\powershell.exe"),
            end < 0 ? "" : raw.Substring(end).TrimStart());
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        info.EnvironmentVariables["SystemRoot"] = root;
        using (var child = Process.Start(info)) {
            var output = child.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            var error = child.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            child.WaitForExit();
            Task.WaitAll(output, error);
            return child.ExitCode;
        }
    }
}
