using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32;

namespace KJDraw.Thumbnail.Setup
{
    // All writes are relative to the current user's Classes key. The setup tests
    // inject a separate in-memory implementation, including for conflict checks.
    internal interface IClasses
    {
        string Read(string key, string name, bool merged);
        string UserChoice();
        bool Exists(string key, bool merged);
        void Add(string key, string name, string value);
        void Remove(string key, string name, string expected);
        void PruneIfEmpty(string key);
        void Notify();
    }

    internal sealed class UserClasses : IClasses
    {
        private const string Root = @"Software\Classes\";
        private static RegistryKey Open(string key, bool merged)
        {
            return merged ? Registry.ClassesRoot.OpenSubKey(key)
                          : Registry.CurrentUser.OpenSubKey(Root + key);
        }
        private static string ReadString(RegistryKey k, string name)
        {
            if (k == null) return null;
            object value = k.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
            if (value == null) return null;
            if (k.GetValueKind(name) != RegistryValueKind.String)
                throw new InvalidOperationException("Unexpected registry value type. Nothing will be overwritten.");
            return (string)value;
        }
        public string Read(string key, string name, bool merged)
        {
            using (var k = Open(key, merged)) return ReadString(k, name);
        }
        public string UserChoice()
        {
            using (var k = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.dxf\UserChoice"))
                return ReadString(k, "ProgId");
        }
        public bool Exists(string key, bool merged)
        {
            using (var k = Open(key, merged)) return k != null;
        }
        public void Add(string key, string name, string value)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(Root + key))
            {
                if (ReadString(k, name) != null) throw new IOException("Value occupied: " + key);
                k.SetValue(name, value, RegistryValueKind.String);
            }
        }
        public void Remove(string key, string name, string expected)
        {
            using (var k = Registry.CurrentUser.OpenSubKey(Root + key, true))
            {
                if (ReadString(k, name) != expected) throw new IOException("Value changed: " + key);
                k.DeleteValue(name);
            }
        }
        public void PruneIfEmpty(string key)
        {
            using (var k = Open(key, false))
                if (k == null || k.SubKeyCount != 0 || k.ValueCount != 0) return;
            Registry.CurrentUser.DeleteSubKey(Root + key, false);
        }
        [DllImport("shell32.dll")]
        private static extern void SHChangeNotify(uint eventId, uint flags, IntPtr first, IntPtr second);
        public void Notify() { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }
    }

    internal sealed class Deployment
    {
        internal const string Id = "{60D76E10-703E-4083-9362-B81847CE487D}";
        internal const string ClassKey = @"CLSID\" + Id;
        internal const string Server = ClassKey + @"\InprocServer32";
        internal const string Handler = @"\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}";
        internal const string Dxf = ".dxf" + Handler;
        internal const string FileName = "KJDraw.Thumbnail.dll";
        private const string ClassName = "KJDraw.Thumbnail.DxfThumbnail";
        private static readonly string[] Keys = { ".dxf", @".dxf\ShellEx", Dxf, ClassKey, Server };
        private readonly string folder, dll, receipt, source;
        private readonly IClasses registry;
        private readonly Action probe;
        internal Deployment(IClasses registry, string source, string folder, Action probe)
        {
            this.registry = registry;
            this.source = source;
            this.folder = folder;
            this.probe = probe;
            dll = Path.Combine(folder, FileName);
            receipt = Path.Combine(folder, "installation.txt");
        }

        private sealed class Entry
        {
            public readonly string Key, Name, Value;
            public Entry(string key, string name, string value) { Key = key; Name = name; Value = value; }
        }
        private Entry[] Entries(string assembly)
        {
            return new[] {
                new Entry(ClassKey, "", ClassName),
                new Entry(Server, "Class", ClassName),
                new Entry(Server, "Assembly", assembly),
                new Entry(Server, "RuntimeVersion", "v4.0.30319"),
                new Entry(Server, "ThreadingModel", "Both"),
                new Entry(Server, "CodeBase", new Uri(dll).AbsoluteUri),
                new Entry(Server, "", "mscoree.dll"),
                new Entry(Dxf, "", Id)
            };
        }
        private static string Digest(string path)
        {
            using (var data = File.OpenRead(path))
            using (var hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(data)).Replace("-", "");
        }
        private void CheckPaths()
        {
            foreach (var item in new[] { folder, dll, receipt })
                if ((Directory.Exists(item) || File.Exists(item)) &&
                    (File.GetAttributes(item) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("Refusing a redirected install path: " + item);
        }
        private string Conflict(bool owned)
        {
            string[] types = { ".dxf", @"SystemFileAssociations\.dxf", registry.UserChoice(),
                               registry.Read(".dxf", "", true), registry.Read(".dxf", "", false) };
            foreach (string type in types.Where(t => !String.IsNullOrEmpty(t)).Distinct())
            {
                string value = registry.Read(type + Handler, "", true);
                if (value != null && !(owned && type == ".dxf" && value == Id))
                    return "Existing thumbnail provider for " + type + ": " + value;
            }
            if (!owned && (registry.Exists(ClassKey, true) || registry.Exists(ClassKey, false)))
                return "COM class already exists without an installation receipt.";
            return null;
        }

        // The receipt contains no paths or arbitrary registry keys. Bits mark
        // existing keys so an uninstall preserves even previously empty keys.
        private string[] Receipt()
        {
            string[] data = File.ReadAllLines(receipt);
            if (data.Length != 4 || data[0] != Id || data[1].Length != 64 ||
                !data[2].StartsWith("KJDraw.Thumbnail, Version=", StringComparison.Ordinal) ||
                data[3].Length != Keys.Length || data[3].Any(x => x != '0' && x != '1'))
                throw new IOException("Invalid installation receipt. No changes made.");
            return data;
        }
        private void Prune(string bits)
        {
            for (int i = Keys.Length - 1; i >= 0; i--)
                if (bits[i] == '0') registry.PruneIfEmpty(Keys[i]);
        }
        private void CleanupDirectory()
        {
            if (Directory.Exists(folder) && !Directory.EnumerateFileSystemEntries(folder).Any())
                Directory.Delete(folder, false);
        }
        internal string Status()
        {
            CheckPaths();
            bool owned = File.Exists(receipt);
            string conflict = Conflict(owned);
            if (conflict != null) return (owned ? "Changed: " : "Blocked: ") + conflict;
            if (!owned) return File.Exists(dll) ? "Blocked: unmanaged DLL" : "Absent";
            string[] data = Receipt();
            if (!File.Exists(dll) || Digest(dll) != data[1]) return "Changed: missing or replaced DLL";
            foreach (Entry item in Entries(data[2]))
                if (registry.Read(item.Key, item.Name, false) != item.Value ||
                    registry.Read(item.Key, item.Name, true) != item.Value)
                    return "Changed: incomplete registration at " + item.Key;
            return "Installed";
        }
        internal void Verify()
        {
            if (Status() != "Installed") throw new IOException("Registration or file checks failed.");
            probe();
        }
        internal void Install(bool apply)
        {
            string status = Status();
            if (status == "Installed")
            {
                if (Digest(source) != Digest(dll))
                    throw new IOException("Different build installed. Uninstall it first.");
                return;
            }
            if (status != "Absent") throw new InvalidOperationException(status + ". Refusing to replace existing state.");
            var assembly = AssemblyName.GetAssemblyName(source);
            if (assembly.Name != "KJDraw.Thumbnail") throw new InvalidDataException("Unexpected assembly.");
            var data = new[] { Id, Digest(source), assembly.FullName,
                String.Concat(Keys.Select(k => registry.Exists(k, false) ? "1" : "0")) };
            if (!apply) return;

            Directory.CreateDirectory(folder);
            CheckPaths();
            bool copied = false, journal = false;
            var added = new List<Entry>();
            try
            {
                using (var stream = new FileStream(receipt, FileMode.CreateNew, FileAccess.Write))
                using (var writer = new StreamWriter(stream))
                {
                    journal = true;
                    foreach (var line in data) writer.WriteLine(line);
                }
                File.Copy(source, dll, false);
                copied = true;
                if (Digest(dll) != data[1]) throw new IOException("Copy verification failed.");
                foreach (var item in Entries(data[2]))
                {
                    if (item.Key == Dxf)
                    {
                        probe();
                        string conflict = Conflict(true);
                        if (conflict != null || registry.Read(Dxf, "", true) != null)
                            throw new IOException("Association changed during installation.");
                    }
                    if (registry.Read(item.Key, item.Name, true) != null)
                        throw new IOException("Registration changed during installation.");
                    registry.Add(item.Key, item.Name, item.Value);
                    added.Add(item);
                }
                if (Status() != "Installed") throw new IOException("Post-install verification failed.");
                registry.Notify();
            }
            catch (Exception failure)
            {
                try
                {
                    added.Reverse();
                    foreach (var item in added)
                        if (registry.Read(item.Key, item.Name, false) == item.Value)
                            registry.Remove(item.Key, item.Name, item.Value);
                    Prune(data[3]);
                    if (copied && File.Exists(dll) && Digest(dll) == data[1]) File.Delete(dll);
                    if (journal) File.Delete(receipt);
                    CleanupDirectory();
                    registry.Notify();
                }
                catch (Exception rollback)
                {
                    throw new IOException(failure.Message + " Rollback incomplete. Inspect status and retry uninstall. " + rollback.Message);
                }
                throw;
            }
        }

        internal void Uninstall(bool apply)
        {
            CheckPaths();
            if (!File.Exists(receipt))
            {
                if (File.Exists(dll) || registry.Read(Dxf, "", false) == Id || registry.Exists(ClassKey, false))
                    throw new IOException("Missing installation receipt. Preserving unowned files and settings.");
                return;
            }
            var data = Receipt();
            if (File.Exists(dll) && Digest(dll) != data[1])
                throw new IOException("Installed DLL has changed. Refusing to delete it.");
            var owned = new List<Entry>();
            foreach (var item in Entries(data[2]).Reverse())
            {
                var value = registry.Read(item.Key, item.Name, false);
                if (value == null) continue;
                if (value == item.Value) owned.Add(item);
                else if (item.Key != Dxf) throw new IOException("COM settings have changed. No changes made.");
                // A later handler owns the association. Leave its value intact.
            }
            if (!apply) return;
            var removed = new List<Entry>();
            try
            {
                foreach (var item in owned)
                {
                    registry.Remove(item.Key, item.Name, item.Value);
                    removed.Add(item);
                }
                Prune(data[3]);
                if (File.Exists(dll)) File.Delete(dll);
            }
            catch (Exception failure)
            {
                try
                {
                    removed.Reverse();
                    foreach (var item in removed)
                        if (registry.Read(item.Key, item.Name, false) == null &&
                            registry.Read(item.Key, item.Name, true) == null)
                            registry.Add(item.Key, item.Name, item.Value);
                    registry.Notify();
                }
                catch (Exception rollback)
                {
                    throw new IOException(failure.Message + " Recovery incomplete. Inspect status and retry uninstall. " + rollback.Message);
                }
                throw;
            }
            File.Delete(receipt);
            CleanupDirectory();
            registry.Notify();
        }
    }

    internal static class Setup
    {
        private static void Probe()
        {
            string file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "probe", "ThumbnailActivationTest.exe");
            using (Process p = Process.Start(new ProcessStartInfo(file) {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(file)
            }))
            {
                if (!p.WaitForExit(30000)) { p.Kill(); throw new IOException("COM activation timed out."); }
                if (p.ExitCode != 0) throw new IOException("Registered COM activation or thumbnail check failed.");
            }
        }
        public static int Main(string[] args)
        {
            string action = args.Length == 0 ? "status" : args[0].ToLowerInvariant();
            bool apply = args.Length == 2 && args[1] == "--apply";
            bool edit = action == "install" || action == "uninstall";
            if (args.Length > 1 && (!apply || !edit) || !edit && action != "status" && action != "verify")
            {
                Console.Error.WriteLine("ThumbnailSetup.exe status | verify | install [--apply] | uninstall [--apply]");
                return 2;
            }
            try
            {
                using (var mutex = new Mutex(false, @"Local\KJDraw.DxfThumbnail.Setup"))
                {
                    try { if (!mutex.WaitOne(0)) throw new IOException("Another setup operation is running."); }
                    catch (AbandonedMutexException) { }
                    try
                    {
                        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KJDraw.DxfThumbnail");
                        var setup = new Deployment(new UserClasses(),
                            Path.Combine(AppDomain.CurrentDomain.BaseDirectory, Deployment.FileName), folder, Probe);
                        string status = setup.Status();
                        Console.WriteLine("Current user / x64 / " + folder);
                        Console.WriteLine("Status: " + status);
                        if (action == "status") return status == "Installed" || status == "Absent" ? 0 : 3;
                        if (action == "verify") { setup.Verify(); Console.WriteLine("COM verification passed."); return 0; }
                        if (action == "install")
                            Console.WriteLine("Copies the local x64 DLL and verifies COM before associating .dxf. Existing handlers are protected.");
                        else Console.WriteLine("Removes owned settings and files only. A later third-party association is retained.");
                        Console.WriteLine((apply ? "Applying " : "Preview only: ") + action +
                            " / HKCU Software\\Classes\\" + Deployment.ClassKey + " and " + Deployment.Dxf);
                        if (action == "install") setup.Install(apply);
                        else setup.Uninstall(apply);
                        if (apply) Console.WriteLine("Result: " + setup.Status());
                        else Console.WriteLine("No changes. Use --apply to confirm this action.");
                        return 0;
                    }
                    finally { mutex.ReleaseMutex(); }
                }
            }
            catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
        }
    }
}
