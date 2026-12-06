// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using System.Windows.Forms;
using System.Text;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
[assembly:AssemblyTitle("CapriCore")]
[assembly:AssemblyProduct("CapriCore")]
[assembly:AssemblyCompany("Overyx and CapriCore contributors")]
internal static class CapriApplication {
    [STAThread] private static int Main(string[] args) {
        string root=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        if(args.Length==1 && args[0]=="--teleport") return 0; // An older Explorer menu can still reference this launcher.
        try {
            if(CapriUpdateState.BlocksStartup(root)) {
                CapriSetupLocale.SelectInstalled(root);
                ShowFailure(CapriSetupLocale.Text("launcherUpdateActive",
                    "An update is running or was interrupted. Wait for it to finish. If the update window is closed, run Capri Setup to repair the installation. Your data will be kept."),
                    MessageBoxIcon.Warning);
                return 1;
            }
            string node=Path.Combine(root,".runtime",CapriApplicationInfo.NodeDirectory,"node.exe");
            string cli=Path.Combine(root,"packages","runtime","bin","capri.mjs");
            ProcessStartInfo start=new ProcessStartInfo(node,"\""+cli+"\" desktop --wait");
            start.WorkingDirectory=root;start.UseShellExecute=false;start.CreateNoWindow=true;start.RedirectStandardError=true;start.RedirectStandardOutput=true;
            using(Process process=Process.Start(start)) {
                StringBuilder errors=new StringBuilder();
                process.ErrorDataReceived+=(sender,eventArgs)=>{if(eventArgs.Data!=null)lock(errors){errors.AppendLine(eventArgs.Data);if(errors.Length>4000)errors.Remove(0,errors.Length-4000);}};
                process.OutputDataReceived+=(sender,eventArgs)=>{};
                process.BeginErrorReadLine();process.BeginOutputReadLine();process.WaitForExit();
                if(process.ExitCode!=0)throw new InvalidOperationException(errors.ToString());
            }
            return 0;
        } catch(Exception error) {
            CapriSetupLocale.SelectInstalled(root);
            ShowFailure(CapriSetupLocale.Text("launcherFailed","CapriCore could not start.")+"\n"+error.Message,
                MessageBoxIcon.Error);
            return 1;
        }
    }
    private static void ShowFailure(string text, MessageBoxIcon icon) {
        MessageBox.Show(text,"CapriCore",MessageBoxButtons.OK,icon,MessageBoxDefaultButton.Button1,
            CapriSetupLocale.RightToLeft ? MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign : 0);
    }
}

// Keep this bootstrap check equivalent to runtime/src/host/update-state.mjs.
// Do not delete receipts here or trust a dead worker as proof of rollback.
internal static class CapriUpdateState {
    [StructLayout(LayoutKind.Sequential)] private struct FileInformation {
        public uint Attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME Created,Accessed,Written;
        public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
    }
    [DllImport("kernel32.dll",SetLastError=true)] private static extern bool GetFileInformationByHandle(SafeFileHandle file,out FileInformation info);
    private static Dictionary<string,object> Record(string file,int maximum) {
        for(string cursor=Path.GetFullPath(file);cursor!=null;cursor=Path.GetDirectoryName(cursor)) {
            if((File.GetAttributes(cursor)&FileAttributes.ReparsePoint)!=0)throw new IOException("Linked update metadata");
        }
        using(FileStream stream=File.OpenRead(file)) {
            FileInformation info;
            if(!GetFileInformationByHandle(stream.SafeFileHandle,out info)||info.Links!=1)throw new IOException("Linked update metadata");
            if(stream.Length>maximum)throw new IOException("Update metadata exceeds its limit");
            using(StreamReader reader=new StreamReader(stream,Encoding.UTF8,true)) {
                return new JavaScriptSerializer {MaxJsonLength=maximum,RecursionLimit=64}.Deserialize<Dictionary<string,object>>(reader.ReadToEnd());
            }
        }
    }
    private static object Value(Dictionary<string,object> record,string key) {
        object value;return record!=null&&record.TryGetValue(key,out value)?value:null;
    }
    private static bool Pending(string active,string backups,bool fullSetup) {
        if(!File.Exists(active))return false;
        Dictionary<string,object> pending=Record(active,65536);
        string id=Value(pending,"id") as string;
        string pattern=fullSetup?"^setup-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$":"^[a-f0-9-]{36}$";
        if(!Object.Equals(Value(pending,"schemaVersion"),1)||id==null||!System.Text.RegularExpressions.Regex.IsMatch(id,pattern))return true;
        Dictionary<string,object> journal=Record(Path.Combine(backups,id,"journal.json"),(fullSetup?4:2)*1024*1024);
        string phase=Value(journal,"phase") as string;
        if(!Object.Equals(Value(journal,"schemaVersion"),1)||!Object.Equals(Value(journal,"id"),id))return true;
        return fullSetup?(phase!="committed"&&phase!="reverted"):(phase!="complete"&&phase!="rolled-back");
    }
    private static bool OwnerActive(Dictionary<string,object> owner,string stamp) {
        object value=Value(owner,"pid");
        if(!(value is int)||(int)value<=0)return true;
        try {
            using(Process worker=Process.GetProcessById((int)value)) {
                if(worker.HasExited)return false;
                return stamp==null||worker.StartTime.ToUniversalTime().Ticks.ToString(System.Globalization.CultureInfo.InvariantCulture)==stamp;
            }
        } catch(ArgumentException){return false;}
    }
    private static bool LeaseActive(string cache) {
        string directory=Path.Combine(cache,"install.lock.json");
        if(Directory.Exists(directory)) {
            if((File.GetAttributes(directory)&FileAttributes.ReparsePoint)!=0)return true;
            string[] entries=Directory.GetFileSystemEntries(directory);
            if(entries.Length>1)return true;
            if(entries.Length==1) {
                Dictionary<string,object> owner=Record(entries[0],65536);
                string id=Value(owner,"id") as string, stamp=Value(owner,"startedAt") as string;
                if(!Object.Equals(Value(owner,"schemaVersion"),1)||id==null||
                    !System.Text.RegularExpressions.Regex.IsMatch(id,"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$")||
                    Path.GetFileName(entries[0])!="owner-"+id+".json"||stamp==null||
                    !System.Text.RegularExpressions.Regex.IsMatch(stamp,"^\\d{1,32}$"))return true;
                if(OwnerActive(owner,stamp))return true;
            }
            return false;
        }
        string file=directory;
        if(!File.Exists(file))return false;
        if(new FileInfo(file).Length==0)return (DateTime.UtcNow-File.GetLastWriteTimeUtc(file)).TotalSeconds<30;
        return OwnerActive(Record(file,65536),null);
    }
    internal static bool BlocksStartup(string root) {
        string updates=Path.Combine(root,".runtime","updates"), setup=Path.Combine(root,".runtime","installer");
        try {
            return Pending(Path.Combine(updates,"active.json"),Path.Combine(updates,"backups"),false)||
                Pending(Path.Combine(setup,"setup-active.json"),Path.Combine(setup,"backups"),true)||
                LeaseActive(setup);
        } catch {return true;}
    }
}
