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
    static void Main() {
        SetProcessDPIAware();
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
}
