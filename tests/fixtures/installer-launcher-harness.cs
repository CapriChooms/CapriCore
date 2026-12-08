// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;

internal static class CapriPayloadInfo {
    internal static readonly string Sha256="",VoiceSha256="",CameraSha256="",UvSha256="",CharactersSha256="";
}

internal static class InstallerLauncherHarness {
    private static ProcessStartInfo Start(string args) {
        return new ProcessStartInfo(Assembly.GetExecutingAssembly().Location,args) {
            UseShellExecute=false,CreateNoWindow=true
        };
    }

    private static void Check(bool condition,string message) {
        if(!condition)throw new InvalidOperationException(message);
    }

    private static int CheckPayloadCleanup(string fixture) {
        string source=Path.Combine(fixture,"payload");
        string active=Path.Combine(fixture,"active.json");
        using(var gate=new Mutex(false)) {
            var first=CapriSetup.LeasePayload(source);
            var second=CapriSetup.LeasePayload(source);
            string bundled=Path.Combine(source,"test.txt");
            File.WriteAllText(bundled,"verified payload");

            CapriSetup.ReleasePayload(gate,first,source,active);
            Check(File.Exists(bundled),"Another launcher still uses this payload.");

            File.WriteAllText(active,"paused transaction");
            CapriSetup.ReleasePayload(gate,second,source,active);
            Check(File.Exists(bundled),"Recovery still needs this payload.");

            File.Delete(active);
            CapriSetup.ReleasePayload(gate,CapriSetup.LeasePayload(source),source,active);
            Check(!Directory.Exists(source),"Inactive payload should be removed.");
        }
        return 0;
    }

    private static int CheckProvisioning(string fixture) {
        SecurityIdentifier user;
        using(var identity=WindowsIdentity.GetCurrent())user=identity.User;
        var system=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
        var admins=new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null);
        var everyone=new SecurityIdentifier(WellKnownSidType.WorldSid,null);
        string folder=Path.Combine(fixture,"provisioned folder");
        CapriSetup.CreateProvisionedDirectory(folder,user);
        var acl=Directory.GetAccessControl(folder,AccessControlSections.Access);
        Check(acl.AreAccessRulesProtected,"Installation ACL must not inherit unrelated parent permissions.");
        var rules=acl.GetAccessRules(true,false,typeof(SecurityIdentifier));
        Check(rules.Count==3,"Expected exactly the setup user, System and Administrators.");
        var inherited=InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit;
        foreach(FileSystemAccessRule rule in rules) {
            var sid=(SecurityIdentifier)rule.IdentityReference;
            Check(sid==user||sid==system||sid==admins,"Unexpected installation ACL principal.");
            var expected=sid==user?FileSystemRights.Modify:FileSystemRights.FullControl;
            Check(rule.AccessControlType==AccessControlType.Allow&&rule.InheritanceFlags==inherited&&
                (rule.FileSystemRights&~FileSystemRights.Synchronize)==(expected&~FileSystemRights.Synchronize),
                "Unexpected installation ACL access rights.");
        }
        string file=Path.Combine(Directory.CreateDirectory(Path.Combine(folder,"child")).FullName,"test.txt");
        File.WriteAllText(file,"first");
        File.WriteAllText(file,"updated");
        Check(File.ReadAllText(file)=="updated","The user cannot write inside the provisioned folder.");
        File.Delete(file);

        string existing=Path.Combine(fixture,"existing folder");
        Directory.CreateDirectory(existing);
        string original=Directory.GetAccessControl(existing,AccessControlSections.Access).GetSecurityDescriptorSddlForm(AccessControlSections.Access);
        CapriSetup.CreateProvisionedDirectory(existing,user);
        string current=Directory.GetAccessControl(existing,AccessControlSections.Access).GetSecurityDescriptorSddlForm(AccessControlSections.Access);
        Check(original==current,"Provisioning changed an existing folder's ACL.");

        string blocked=Path.Combine(fixture,"group target");
        foreach(var group in new[]{everyone,admins}) {
            try {
                CapriSetup.CreateProvisionedDirectory(blocked,group);
                throw new InvalidOperationException("Provisioning accepted a group in place of the setup user.");
            }catch(UnauthorizedAccessException){}
            Check(!Directory.Exists(blocked),"An invalid SID created the installation folder.");
        }
        return 0;
    }

    private static int CheckUpdateOrigin(string fixture) {
        string installation=Path.Combine(fixture,"Capri core test");
        string cache=Path.Combine(installation,".runtime","updates","downloads");
        string mirror=Path.Combine(cache,"gitlab");
        string hash=new string('a',64);
        string identity=Path.Combine(installation,".capri-install.json");
        Directory.CreateDirectory(mirror);
        File.WriteAllText(identity,"{}");
        string[] paths={
            Path.Combine(cache,hash+".exe"),
            Path.Combine(mirror,hash+".exe"),
            Path.Combine(cache,"manual-setup.exe"),
            Path.Combine(installation,hash+".exe"),
            Path.Combine(cache,hash.ToUpperInvariant()+".exe")
        };
        foreach(string file in paths)File.WriteAllText(file,"fixture, never executed");
        Check(CapriSetup.InferUpdateTarget(installation,paths[0])==installation,"Expected a managed GitHub update.");
        Check(CapriSetup.InferUpdateTarget(installation,paths[1])==installation,"Expected a managed GitLab update.");
        Check(CapriSetup.InferUpdateTarget(fixture,paths[0])=="","A different cwd must not select an installation.");
        for(int i=2;i<paths.Length;i++)
            Check(CapriSetup.InferUpdateTarget(installation,paths[i])=="","Manual Setup must not select the update flow.");
        File.Delete(identity);
        Check(CapriSetup.InferUpdateTarget(installation,paths[0])=="","An unmarked folder must not select the update flow.");
        return 0;
    }

    private static int Main(string[] args) {
        if(args[0]=="compiler-environment") {
            try {
                string library=Environment.GetEnvironmentVariable("LIB");
                Check(!String.IsNullOrEmpty(library)&&!Directory.Exists(library),"Expected a missing compiler library path.");
                var start=Start("compiler-environment-child");
                start.RedirectStandardError=start.RedirectStandardOutput=true;
                CapriSetup.RunWizard(start,Path.Combine(args[1],"ui.jsonl"));
                Check(Environment.GetEnvironmentVariable("LIB")==library,"The launcher changed its own environment.");
                return 0;
            }catch(Exception error){Console.Error.WriteLine(error);return 1;}
        }
        if(args[0]=="compiler-environment-child") {
            if(Environment.GetEnvironmentVariable("LIB")==null)return 0;
            Console.Error.WriteLine("The wizard inherited the compiler library path.");
            return 1;
        }
        if(args[0]=="payload-cleanup") {
            try {return CheckPayloadCleanup(args[1]);}
            catch(Exception error){Console.Error.WriteLine(error);return 1;}
        }
        if(args[0]=="provision-fixture") {
            try {return CheckProvisioning(args[1]);}
            catch(Exception error){Console.Error.WriteLine(error);return 1;}
        }
        if(args[0]=="update-origin") {
            try {return CheckUpdateOrigin(args[1]);}
            catch(Exception error){Console.Error.WriteLine(error);return 1;}
        }
        if(args[0]=="hold") {Thread.Sleep(12000);return 0;}
        if(args[0]=="abrupt") {
            var start=Start("hold");
            // Redirect one stream so the other inherited pipe handles reach the grandchild.
            start.RedirectStandardInput=true;
            using(Process child=Process.Start(start))File.WriteAllText(args[1],child.Id.ToString());
            return 5;
        }
        if(args[0]=="failure") {Console.Error.WriteLine("fixture startup error");return 5;}

        string uiLog=Path.Combine(args[0],"ui.jsonl");
        string pidFile=Path.Combine(args[0],"descendant.pid");
        File.WriteAllText(Path.ChangeExtension(uiLog,"worker.json"),"{\"session\":\"fixture\"}");
        var wizard=Start("abrupt \""+pidFile+"\"");
        wizard.RedirectStandardError=wizard.RedirectStandardOutput=true;
        try {
            CapriSetup.RunWizard(wizard,uiLog);
            using(Process child=Process.GetProcessById(Int32.Parse(File.ReadAllText(pidFile)))) {
                if(child.HasExited)return 2;
                child.Kill();
            }
        }catch(Exception error) {Console.Error.WriteLine(error);return 3;}

        File.Delete(Path.ChangeExtension(uiLog,"worker.json"));
        wizard=Start("failure");
        wizard.RedirectStandardError=wizard.RedirectStandardOutput=true;
        try {CapriSetup.RunWizard(wizard,uiLog);}
        catch(InvalidOperationException error) {
            if(error.Message.Contains("5 / 0x00000005") && error.Message.Contains("fixture startup error"))
                return 0;
            Console.Error.WriteLine(error);
        }
        return 4;
    }
}
