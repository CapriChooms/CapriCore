// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading;
using System.Threading.Tasks;

internal static class CapriSetup {
    private static readonly object LogLock=new object();
    private static string diagnosticLog="";
    private static void Log(string kind,string message) {
        if(String.IsNullOrEmpty(diagnosticLog))return;
        try {lock(LogLock) {
            if(File.Exists(diagnosticLog)&&new FileInfo(diagnosticLog).Length>2*1024*1024){
                string previous=diagnosticLog+".previous";NoLinks(previous);
                if(File.Exists(previous))File.Delete(previous);File.Move(diagnosticLog,previous);
            }
            File.AppendAllText(diagnosticLog,new JavaScriptSerializer().Serialize(new {timestamp=DateTime.UtcNow.ToString("o"),kind=kind,message=message})+"\n",new UTF8Encoding(false));
        }}catch{}
    }
    private static string L(string key) { return CapriSetupLocale.Text(key); }

    internal static void RunWizard(ProcessStartInfo start,string uiLog) {
        // Setup uses explicit framework references. A stale toolchain LIB path
        // makes Windows PowerShell treat its compiler warning as a startup error.
        start.EnvironmentVariables.Remove("LIB");
        using(Process wizard=Process.Start(start)) {
            Log("ui-process-start","PID "+wizard.Id+"; log="+uiLog);
            StringBuilder error=new StringBuilder();
            var stderrDone=new TaskCompletionSource<bool>();
            var stdoutDone=new TaskCompletionSource<bool>();
            wizard.ErrorDataReceived+=delegate(object sender,DataReceivedEventArgs data) {
                if(data.Data==null){stderrDone.TrySetResult(true);return;}
                lock(error) {
                    if(error.Length<12000)error.AppendLine(data.Data);
                }
                Log("ui-stderr",data.Data);
            };
            wizard.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs data) {
                if(data.Data==null)stdoutDone.TrySetResult(true);
                else Log("ui-stdout",data.Data);
            };
            wizard.BeginErrorReadLine();
            wizard.BeginOutputReadLine();
            // A descendant can inherit a pipe and keep it open after the wizard exits.
            // Wait for the wizard process itself, then give diagnostics a bounded drain.
            while(!wizard.WaitForExit(1000)) {}
            int exitCode=wizard.ExitCode;
            Log("ui-process-exit","PID "+wizard.Id+"; exitCode="+exitCode);
            if(!Task.WaitAll(new Task[]{stderrDone.Task,stdoutDone.Task},750))
                Log("ui-stream-drain-timeout","At least one output stream remained open after the wizard exited.");
            if(exitCode==0)return;
            if(File.Exists(Path.ChangeExtension(uiLog,"worker.json"))) {
                Log("ui-exit-delegated","The installer session owns recovery and its final status.");
                return;
            }
            string details;
            lock(error)details=error.ToString().Trim();
            throw new InvalidOperationException(L("wizardFailed")+"\n"+L("technicalDetails")+":\n"+
                "powershell.exe ("+exitCode+" / 0x"+unchecked((uint)exitCode).ToString("X8")+")"+
                (details.Length==0?"":"\n"+details));
        }
    }
    private static void NoLinks(string file) {
        string cursor=Path.GetFullPath(file);
        while(!String.IsNullOrEmpty(cursor)) {
            if((Directory.Exists(cursor)||File.Exists(cursor)) && (File.GetAttributes(cursor)&FileAttributes.ReparsePoint)!=0) throw new InvalidOperationException(L("bootstrapLinks"));
            cursor=Path.GetDirectoryName(cursor);
        }
    }
    private static string Hex(byte[] bytes) {return BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();}
    private const string PayloadLeaseFile = ".payload-in-use";

    internal static FileStream LeasePayload(string source) {
        NoLinks(source);
        Directory.CreateDirectory(source);
        string marker = Path.Combine(source, PayloadLeaseFile);
        NoLinks(marker);
        return new FileStream(marker, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.ReadWrite);
    }

    internal static void ReleasePayload(Mutex extractionLock, FileStream lease, string source, string activeSession) {
        bool acquired = false;
        try {
            try { acquired = extractionLock.WaitOne(0); }
            catch (AbandonedMutexException) { acquired = true; }
            lease.Dispose();
            if (!acquired) return;

            // The recovering wizard and detached worker can still need this source.
            NoLinks(activeSession);
            if (File.Exists(activeSession)) return;
            string marker = Path.Combine(source, PayloadLeaseFile);
            NoLinks(marker);
            using (new FileStream(marker, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) {}

            var directories = new System.Collections.Generic.Stack<string>();
            directories.Push(source);
            while (directories.Count != 0) {
                foreach (string entry in Directory.EnumerateFileSystemEntries(directories.Pop())) {
                    FileAttributes attributes = File.GetAttributes(entry);
                    if ((attributes & FileAttributes.ReparsePoint) != 0) return;
                    if ((attributes & FileAttributes.Directory) != 0) directories.Push(entry);
                }
            }
            Directory.Delete(source, true);
        } catch (Exception error) {
            Log("payload-cleanup-skipped", error.Message);
        } finally {
            lease.Dispose();
            if (acquired) extractionLock.ReleaseMutex();
        }
    }
    private static bool Matches(ZipArchiveEntry entry,string file) {
        NoLinks(file);
        if(!File.Exists(file)||new FileInfo(file).Length!=entry.Length)return false;
        using(SHA256 hash=SHA256.Create())
        using(Stream current=File.OpenRead(file))
        using(Stream expected=entry.Open())return Hex(hash.ComputeHash(current))==Hex(hash.ComputeHash(expected));
    }
    private static string Unpack(string target, bool explicitTarget, string resource, string checksum, long maximumSize) {
        target=Path.GetFullPath(target).TrimEnd(Path.DirectorySeparatorChar);NoLinks(target);
        if(explicitTarget && Directory.Exists(target) && Directory.GetFileSystemEntries(target).Length>0)throw new InvalidOperationException(L("bootstrapEmptyFolder"));
        Directory.CreateDirectory(target);
        using(Stream input=Assembly.GetExecutingAssembly().GetManifestResourceStream(resource)) {
            if(input==null||!input.CanSeek)throw new InvalidOperationException(L("bootstrapMissingPayload"));
            using(SHA256 hash=SHA256.Create())if(Hex(hash.ComputeHash(input))!=checksum)throw new InvalidOperationException(L("bootstrapChecksum"));
            input.Position=0;
            using(ZipArchive zip=new ZipArchive(input,ZipArchiveMode.Read,true)) {
                System.Collections.Generic.HashSet<string> seen=new System.Collections.Generic.HashSet<string>(StringComparer.OrdinalIgnoreCase);
                long size=0;
                foreach(ZipArchiveEntry entry in zip.Entries) {
                    string name=entry.FullName.Replace('/',Path.DirectorySeparatorChar);
                    string file=Path.GetFullPath(Path.Combine(target,name));
                    if(Path.IsPathRooted(name)||name.IndexOf(':')>=0||!file.StartsWith(target+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||!seen.Add(file.TrimEnd(Path.DirectorySeparatorChar)))throw new InvalidOperationException(L("bootstrapPath"));
                    size+=entry.Length;if(size>maximumSize)throw new InvalidOperationException(L("bootstrapTooLarge"));NoLinks(file);
                }
                foreach(ZipArchiveEntry entry in zip.Entries) {
                    string file=Path.Combine(target,entry.FullName.Replace('/',Path.DirectorySeparatorChar));
                    if(entry.FullName.EndsWith("/")){Directory.CreateDirectory(file);continue;}
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    // A second Setup must not rewrite sources used by the active worker.
                    if(!Matches(entry,file))entry.ExtractToFile(file,true);
                }
            }
        }
        return target;
    }
    [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    private static extern bool LookupAccountSid(string systemName,byte[] sid,StringBuilder name,ref uint nameChars,
        StringBuilder domain,ref uint domainChars,out int accountType);

    private static bool IsUserAccount(SecurityIdentifier user) {
        const int insufficientBuffer=122,sidTypeUser=1;
        byte[] sid=new byte[user.BinaryLength];user.GetBinaryForm(sid,0);
        uint nameChars=0,domainChars=0;int accountType;
        if(LookupAccountSid(null,sid,null,ref nameChars,null,ref domainChars,out accountType))return accountType==sidTypeUser;
        if(Marshal.GetLastWin32Error()!=insufficientBuffer||nameChars==0||nameChars>32768||domainChars>32768)return false;
        return LookupAccountSid(null,sid,new StringBuilder((int)nameChars),ref nameChars,
            new StringBuilder((int)domainChars),ref domainChars,out accountType)&&accountType==sidTypeUser;
    }

    internal static void CreateProvisionedDirectory(string target,SecurityIdentifier user) {
        if(!IsUserAccount(user))throw new UnauthorizedAccessException("Setup requires a Windows user account.");
        NoLinks(target);
        if(Directory.Exists(target))return;
        var acl=new DirectorySecurity();
        acl.SetAccessRuleProtection(true,false);
        var inherit=InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit;
        acl.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null),
            FileSystemRights.FullControl,inherit,PropagationFlags.None,AccessControlType.Allow));
        acl.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null),
            FileSystemRights.FullControl,inherit,PropagationFlags.None,AccessControlType.Allow));
        acl.AddAccessRule(new FileSystemAccessRule(user,FileSystemRights.Modify,inherit,
            PropagationFlags.None,AccessControlType.Allow));
        Directory.CreateDirectory(target,acl);
    }

    // The elevated invocation can only create the fixed directory. It never
    // opens the user session or runs the PowerShell/Node installation worker.
    private static int ProvisionDefaultTarget(string account, string folderName) {
        try {
            if(folderName!="Capri"&&folderName!="CapriCore")return 1;
            using(var identity=WindowsIdentity.GetCurrent())
                if(!new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator))return 1;
            string target=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),folderName);
            CreateProvisionedDirectory(target,new SecurityIdentifier(account));
            return 0;
        } catch {return 1;}
    }
    // Older desktop versions set the installer cwd but had no explicit update hint.
    internal static string InferUpdateTarget(string workingDirectory,string executable) {
        try {
            if(String.IsNullOrEmpty(workingDirectory)||workingDirectory.Length<4||
                workingDirectory[1]!=':'||workingDirectory[2]!=Path.DirectorySeparatorChar)
                return "";
            string root=Path.GetFullPath(workingDirectory).TrimEnd(Path.DirectorySeparatorChar);
            string path=Path.GetFullPath(executable);
            string name=Path.GetFileName(path);
            if(name.Length!=68||!name.EndsWith(".exe",StringComparison.Ordinal))return "";
            for(int i=0;i<64;i++){
                char ch=name[i];
                if((ch<'0'||ch>'9')&&(ch<'a'||ch>'f'))return "";
            }
            string cache=Path.Combine(root,".runtime","updates","downloads");
            string parent=Path.GetDirectoryName(path);
            if(!String.Equals(parent,cache,StringComparison.OrdinalIgnoreCase)&&
                !String.Equals(parent,Path.Combine(cache,"gitlab"),StringComparison.OrdinalIgnoreCase))
                return "";
            string identity=Path.Combine(root,".capri-install.json");
            NoLinks(path);NoLinks(identity);
            return File.Exists(path)&&File.Exists(identity)?root:"";
        }catch{return "";} // An unavailable or ambiguous cache opens ordinary Setup.
    }
    [STAThread] private static int Main(string[] args) {
        if((args.Length==2||args.Length==3) && args[0]=="--provision-default-target")
            return ProvisionDefaultTarget(args[1],args.Length==3?args[2]:"Capri");
        Application.EnableVisualStyles();
        bool extract=args.Length==2 && args[0]=="--extract-only";
        try {
            string uiLog="";
            if(!extract) {
                string logs=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Capri","Installer","logs");NoLinks(logs);Directory.CreateDirectory(logs);
                string id=Guid.NewGuid().ToString("N");diagnosticLog=Path.Combine(logs,"launcher-"+id+".jsonl");uiLog=Path.Combine(logs,"ui-"+id+".jsonl");
                Log("launcher-start","PID "+Process.GetCurrentProcess().Id);
            }
            bool chooseLanguage=args.Length==1 && args[0].StartsWith("--language=",StringComparison.Ordinal);
            if(chooseLanguage && !CapriSetupLocale.Select(args[0].Substring("--language=".Length)))throw new ArgumentException(L("unsupportedArguments"));
            if(args.Length>0 && !extract && !chooseLanguage)throw new ArgumentException(L("unsupportedArguments"));
            string cacheKey=CapriPayloadInfo.Sha256;
            string extras=CapriPayloadInfo.VoiceSha256+CapriPayloadInfo.CameraSha256+CapriPayloadInfo.UvSha256+CapriPayloadInfo.CharactersSha256;
            if(!String.IsNullOrEmpty(extras))using(SHA256 keyHash=SHA256.Create())cacheKey=Hex(keyHash.ComputeHash(Encoding.UTF8.GetBytes(CapriPayloadInfo.Sha256+extras)));
            Log("payload",cacheKey);
            string appData=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Capri");
            string target=extract?args[1]:Path.Combine(appData,"Setup",cacheKey);
            using(Mutex payloadLock=new Mutex(false,"Local\\Capri.Setup.Payload."+cacheKey)) {
                FileStream lease=null;
                try {
                    bool acquired=false;
                    string source,voice="";
                    try {
                        try{acquired=payloadLock.WaitOne(30000);}catch(AbandonedMutexException){acquired=true;}
                        if(!acquired)throw new IOException(L("wizardFailed")+"\n"+L("technicalDetails")+": Payload extraction lock timed out.");
                        if(!extract) lease=LeasePayload(target);
                        source=Unpack(target,extract,"CapriPayload",CapriPayloadInfo.Sha256,100*1024*1024);
                        if(!String.IsNullOrEmpty(CapriPayloadInfo.VoiceSha256))voice=Unpack(Path.Combine(source,".bundled-voice"),false,"CapriVoicePayload",CapriPayloadInfo.VoiceSha256,200*1024*1024);
                        if(!String.IsNullOrEmpty(CapriPayloadInfo.CameraSha256))Unpack(Path.Combine(source,".bundled-camera"),false,"CapriCameraPayload",CapriPayloadInfo.CameraSha256,10*1024*1024);
                        if(!String.IsNullOrEmpty(CapriPayloadInfo.UvSha256))Unpack(Path.Combine(source,".bundled-uv"),false,"CapriUvPayload",CapriPayloadInfo.UvSha256,64*1024*1024);
                        if(!String.IsNullOrEmpty(CapriPayloadInfo.CharactersSha256))Unpack(Path.Combine(source,".bundled-characters"),false,"CapriCharactersPayload",CapriPayloadInfo.CharactersSha256,128*1024*1024);
                    } finally { if(acquired)payloadLock.ReleaseMutex(); }
                    if(extract)return 0;
                    string script=Path.Combine(source,"packages","installer","windows","wizard.ps1");
                    ProcessStartInfo start=new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),"WindowsPowerShell","v1.0","powershell.exe"),"-NoProfile -STA -ExecutionPolicy Bypass -File \""+script+"\" -Language "+CapriSetupLocale.Language+" -UiLogPath \""+uiLog+"\""+(voice.Length>0?" -BundledVoicePack \""+voice+"\"":""));
                    start.UseShellExecute=false;start.CreateNoWindow=true;start.WorkingDirectory=source;start.RedirectStandardError=true;start.StandardErrorEncoding=Encoding.UTF8;
                    start.RedirectStandardOutput=true;start.StandardOutputEncoding=Encoding.UTF8;
                    string executable=Assembly.GetExecutingAssembly().Location;
                    start.EnvironmentVariables["CAPRI_SETUP_LAUNCHER"]=executable;
                    const string updateTargetEnv="CAPRI_SETUP_UPDATE_TARGET";
                    if(args.Length==0&&String.IsNullOrEmpty(start.EnvironmentVariables[updateTargetEnv])){
                        string inferred=InferUpdateTarget(Directory.GetCurrentDirectory(),executable);
                        if(inferred.Length>0)start.EnvironmentVariables[updateTargetEnv]=inferred;
                    }
                    RunWizard(start,uiLog);
                    return 0;
                } finally {
                    if(lease!=null)ReleasePayload(payloadLock,lease,target,Path.Combine(appData,"Installer","active.json"));
                }
            }
        } catch(Exception error) {
            Log("launcher-error",error.ToString());
            if(extract)File.WriteAllText(Path.Combine(Path.GetTempPath(),"CapriSetup-last-error.txt"),error.ToString());
            else MessageBox.Show(error.Message+"\n\n"+diagnosticLog,L("title"),MessageBoxButtons.OK,
                MessageBoxIcon.Error,MessageBoxDefaultButton.Button1,
                CapriSetupLocale.RightToLeft ? MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign : 0);
            return 1;
        }
    }
}
