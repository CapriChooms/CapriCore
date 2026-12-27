// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

// ddagrab uses adapter-local DXGI output indexes. Electron's display id and array
// ordering are unrelated. Use the same enumeration API as the capture process.
static class Displays {
    [DllImport("dxgi.dll")] static extern int CreateDXGIFactory(ref Guid iid, out IntPtr factory);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern bool EnumDisplaySettings(string name, int mode, IntPtr settings);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Desc {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string name;
        public int left,top,right,bottom,attached,rotation;
        public IntPtr monitor;
    }
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate int Enumerate(IntPtr obj, uint index, out IntPtr result);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate int Describe(IntPtr obj, out Desc desc);

    // All three interfaces derive from IDXGIObject and use slot 7 for their first method.
    static Delegate Method(IntPtr obj, Type type) {
        return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj),7*IntPtr.Size),type);
    }
    static int Rate(string name) {
        var mode=Marshal.AllocHGlobal(220);
        try {
            Marshal.Copy(new byte[220],0,mode,220);
            Marshal.WriteInt16(mode,68,220);
            return EnumDisplaySettings(name,-1,mode) ? Marshal.ReadInt32(mode,184) : 0;
        } finally { Marshal.FreeHGlobal(mode); }
    }
    delegate bool Visit(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr param);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, int flags);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int key, out int value, int size);
    // Enumerate in Z order on the captured monitor. Never read a window
    // title (document, tab or message) or launch an observer for naming.
    static string Application(IntPtr monitor, int owner) {
        string name = "";
        EnumWindows((hwnd, unused) => {
            if (!IsWindowVisible(hwnd) || IsIconic(hwnd) || MonitorFromWindow(hwnd, 0) != monitor ||
                (GetWindowLong(hwnd, -20) & 0x08000080) != 0) return true; // tool/no-activate windows
            int pid, cloaked;
            GetWindowThreadProcessId(hwnd, out pid);
            if (pid == owner || pid <= 0 ||
                (DwmGetWindowAttribute(hwnd, 14, out cloaked, 4) == 0 && cloaked != 0)) return true;
            try {
                using (var process = System.Diagnostics.Process.GetProcessById(pid))
                    name = process.ProcessName;
            } catch (ArgumentException) {} catch (InvalidOperationException) {}
              catch (System.ComponentModel.Win32Exception) {}
            return false;
        }, IntPtr.Zero);
        return name;
    }
    static void Main(string[] args) {
        SetProcessDPIAware();
        int owner, x, y;
        if (args.Length == 4 && args[0] == "--app" && Int32.TryParse(args[1], out x) &&
            Int32.TryParse(args[2], out y) && Int32.TryParse(args[3], out owner)) {
            Console.OutputEncoding = new System.Text.UTF8Encoding(false);
            var monitor = MonitorFromPoint(new Point { x=x, y=y }, 0);
            if (monitor != IntPtr.Zero) Console.WriteLine(Application(monitor, owner));
            return;
        }
        var result=new List<object>();
        var id=new Guid("7b7166ec-21c7-44ae-b21a-c9ae321ae369");
        IntPtr factory;
        Marshal.ThrowExceptionForHR(CreateDXGIFactory(ref id,out factory));
        try {
            IntPtr adapter,output;
            var adapters=(Enumerate)Method(factory,typeof(Enumerate));
            for(uint a=0;adapters(factory,a,out adapter)==0;a++) {
                try {
                    var outputs=(Enumerate)Method(adapter,typeof(Enumerate));
                    for(uint n=0;outputs(adapter,n,out output)==0;n++) {
                        try {
                            Desc d;
                            if (((Describe)Method(output,typeof(Describe)))(output,out d)!=0 || d.attached==0) continue;
                            result.Add(new {adapter=a,output=n,id=d.name,left=d.left,top=d.top,
                                width=d.right-d.left,height=d.bottom-d.top,hz=Rate(d.name)});
                        } finally { Marshal.Release(output); }
                    }
                } finally { Marshal.Release(adapter); }
            }
        } finally { Marshal.Release(factory); }
        Console.WriteLine(new JavaScriptSerializer().Serialize(result));
    }
    [StructLayout(LayoutKind.Sequential)] struct Point { public int x, y; }
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point, int flags);
}
