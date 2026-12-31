using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace KJDraw.Thumbnail.Setup
{
    // Deliberately no Microsoft.Win32 or Explorer calls. A real file copy is
    // installed in a unique directory next to these tests, never in AppData.
    internal sealed class Model : IClasses
    {
        internal readonly Dictionary<string, string> User = new Dictionary<string, string>();
        internal readonly Dictionary<string, string> Machine = new Dictionary<string, string>();
        internal readonly HashSet<string> Keys = new HashSet<string>();
        internal int FailAt, Writes, Notifications;
        internal string Choice;
        internal string Key(string key, string name) { return key + "|" + name; }
        public string Read(string key, string name, bool merged)
        {
            string value;
            if (User.TryGetValue(Key(key, name), out value)) return value;
            if (merged && Machine.TryGetValue(Key(key, name), out value)) return value;
            return null;
        }
        public bool Exists(string key, bool merged)
        {
            return Keys.Contains(key) || merged && Machine.Keys.Any(k => k.StartsWith(key + "|"));
        }
        public string UserChoice() { return Choice; }
        private void BeforeWrite()
        {
            if (++Writes == FailAt) throw new IOException("simulated write failure");
        }
        public void Add(string key, string name, string value)
        {
            BeforeWrite();
            User.Add(Key(key, name), value);
            if (key == Deployment.Dxf) { Keys.Add(".dxf"); Keys.Add(@".dxf\ShellEx"); }
            Keys.Add(key);
        }
        public void Remove(string key, string name, string expected)
        {
            BeforeWrite();
            if (Read(key, name, false) != expected) throw new IOException("changed during removal");
            User.Remove(Key(key, name));
        }
        public void PruneIfEmpty(string key)
        {
            if (!User.Keys.Any(k => k.StartsWith(key + "|")) && !Keys.Any(k => k.StartsWith(key + @"\")))
                Keys.Remove(key);
        }
        public void Notify() { Notifications++; }
    }

    internal static class SetupSelfTest
    {
        private static readonly string Root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory,
            "setup tests " + Guid.NewGuid().ToString("N"));
        private static readonly string Source = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, Deployment.FileName);

        private static void Check(bool ok, string name)
        {
            if (!ok) throw new Exception("Check failed: " + name);
        }
        private static void Reject(Action action)
        {
            try { action(); }
            catch (IOException) { return; }
            catch (InvalidOperationException) { return; }
            throw new Exception("Expected operation to be refused");
        }
        private static Deployment Create(Model m, Action activate = null)
        {
            return new Deployment(m, Source, Root, activate ?? delegate { });
        }
        private static void Clean(Model m)
        {
            Check(m.User.Count == 0 && m.Keys.Count == 0 && !Directory.Exists(Root), "fully removed");
        }
        private static void Run()
        {
            int probes = 0;
            var model = new Model();
            var setup = Create(model, delegate { probes++; });
            setup.Install(false);
            Check(model.Writes == 0 && model.Notifications == 0 && probes == 0, "preview");
            Clean(model);
            setup.Install(true);
            int writes = model.Writes;
            Check(setup.Status() == "Installed" && probes == 1 && model.Notifications == 1, "install");
            Check(model.Read(Deployment.Dxf, "", false) == Deployment.Id, "DXF association");
            Check(model.Read(Deployment.Server, "CodeBase", false) ==
                new Uri(Path.Combine(Root, Deployment.FileName)).AbsoluteUri, "copied DLL path");
            setup.Verify();
            Check(probes == 2, "verify");
            setup.Install(true);
            setup.Uninstall(false);
            Check(model.Writes == writes && setup.Status() == "Installed", "idempotence and preview");
            setup.Uninstall(true);
            setup.Uninstall(true);
            Clean(model);
            for (int i = 1; i <= writes; ++i)
            {
                var m = new Model { FailAt = i };
                var test = Create(m);
                Reject(delegate { test.Install(true); });
                Clean(m);
            }
            for (int i = 1; i <= writes; ++i)
            {
                var m = new Model();
                var test = Create(m);
                test.Install(true);
                m.FailAt = m.Writes + i;
                Reject(delegate { test.Uninstall(true); });
                Check(test.Status() == "Installed", "restore after failed uninstall");
                test.Uninstall(true);
                Clean(m);
            }
            model = new Model();
            setup = Create(model, delegate { throw new IOException("activation failure"); });
            Reject(delegate { setup.Install(true); });
            Clean(model);

            model = new Model();
            setup = Create(model, delegate { model.Add(Deployment.Dxf, "", "Concurrent.ThirdParty"); });
            Reject(delegate { setup.Install(true); });
            Check(model.Read(Deployment.Dxf, "", false) == "Concurrent.ThirdParty" &&
                model.User.Count == 1 && !Directory.Exists(Root), "concurrent handler retained");

            foreach (string key in new[] { Deployment.Dxf, Deployment.ClassKey, "Other.Drawing" + Deployment.Handler,
                                           @"SystemFileAssociations\.dxf" + Deployment.Handler })
            {
                var m = new Model { Choice = "Other.Drawing" };
                m.Machine.Add(m.Key(key, ""), "Third party");
                Reject(delegate { Create(m).Install(true); });
                Check(m.Writes == 0 && m.Machine.Count == 1, "foreign provider");
                Clean(m);
            }
            model = new Model();
            model.Keys.Add(".dxf");
            model.User.Add(model.Key(".dxf", ""), "Other.Drawing");
            setup = Create(model);
            setup.Install(true);
            model.User[model.Key(Deployment.Dxf, "")] = "Replacement";
            setup.Uninstall(true);
            Check(model.Read(Deployment.Dxf, "", false) == "Replacement" &&
                model.Read(".dxf", "", false) == "Other.Drawing" && model.User.Count == 2, "later handler");
            Check(!Directory.Exists(Root), "owned copy removed");

            model = new Model();
            model.Keys.UnionWith(new[] { ".dxf", @".dxf\ShellEx", Deployment.Dxf });
            setup = Create(model);
            setup.Install(true);
            setup.Uninstall(true);
            Check(model.Keys.Count == 3 && model.User.Count == 0, "empty pre-existing keys");

            model = new Model();
            setup = Create(model);
            setup.Install(true);
            string file = Path.Combine(Root, Deployment.FileName);
            using (var handle = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
                Reject(delegate { setup.Uninstall(true); });
            Check(setup.Status() == "Installed", "locked file rollback");
            File.AppendAllText(file, "simulated replacement");
            Reject(delegate { setup.Uninstall(true); });
            Check(File.Exists(file) && setup.Status().StartsWith("Changed:"), "foreign DLL retained");
            File.Copy(Source, file, true);
            setup.Uninstall(true);
            Clean(model);
            model = new Model();
            model.Add(Deployment.Dxf, "", Deployment.Id);
            Reject(delegate { Create(model).Uninstall(true); });
            Check(model.Read(Deployment.Dxf, "", false) == Deployment.Id, "no receipt");

            Console.WriteLine("PASS: isolated install/uninstall, preview, retry, {0} write failures, activation failure, conflict and lock protection.", 2 * writes);
        }
        public static int Main()
        {
            try { Run(); return 0; }
            catch (Exception error) { Console.Error.WriteLine(error); return 1; }
        }
    }
}
