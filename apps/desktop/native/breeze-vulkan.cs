// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

internal static class BreezeVulkan
{
    const string Vulkan = "vulkan-1.dll";
    const uint Vulkan12 = (1u << 22) | (2u << 12);
    // Both output structures have fixed core layouts and no in-line pointers.
    // Allocate their output bodies without duplicating unused limits/features.
    const int OutputBytes = 4096;
    const int BodyOffset = 16; // On x64, sType (with padding) followed by pNext.

    [StructLayout(LayoutKind.Sequential)]
    struct ApplicationInfo
    {
        public uint sType;
        public IntPtr pNext, name;
        public uint applicationVersion;
        public IntPtr engineName;
        public uint engineVersion, apiVersion;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct InstanceInfo
    {
        public uint sType;
        public IntPtr pNext;
        public uint flags;
        public IntPtr application;
        public uint layerCount;
        public IntPtr layers;
        public uint extensionCount;
        public IntPtr extensions;
    }

    [DllImport(Vulkan, CallingConvention = CallingConvention.Winapi)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int vkEnumerateInstanceVersion(out uint version);
    [DllImport(Vulkan, CallingConvention = CallingConvention.Winapi)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int vkCreateInstance(ref InstanceInfo info, IntPtr allocator, out IntPtr instance);
    [DllImport(Vulkan, CallingConvention = CallingConvention.Winapi)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern void vkDestroyInstance(IntPtr instance, IntPtr allocator);
    [DllImport(Vulkan, CallingConvention = CallingConvention.Winapi)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int vkEnumeratePhysicalDevices(IntPtr instance, ref uint count, [Out] IntPtr[] devices);
    [DllImport(Vulkan, CallingConvention = CallingConvention.Winapi)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern void vkGetPhysicalDeviceProperties2(IntPtr device, IntPtr properties);
    [DllImport(Vulkan, CallingConvention = CallingConvention.Winapi)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern void vkGetPhysicalDeviceFeatures2(IntPtr device, IntPtr features);

    static void Header(IntPtr address, int type, IntPtr next)
    {
        Marshal.WriteInt32(address, 0, type);
        Marshal.WriteIntPtr(address, 8, next);
    }

    static List<object> Inventory()
    {
        var result = new List<object>();
        uint version;
        if (IntPtr.Size != 8 || vkEnumerateInstanceVersion(out version) != 0 || version < Vulkan12)
            return result;
        var name = Marshal.StringToHGlobalAnsi("ggml-vulkan");
        var app = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(ApplicationInfo)));
        var output = Marshal.AllocHGlobal(OutputBytes);
        var extension = Marshal.AllocHGlobal(OutputBytes);
        IntPtr instance = IntPtr.Zero;
        try {
            Marshal.StructureToPtr(new ApplicationInfo { name = name, applicationVersion = 1, apiVersion = version }, app, false);
            var create = new InstanceInfo { sType = 1, application = app };
            if (vkCreateInstance(ref create, IntPtr.Zero, out instance) != 0) return result;
            uint count = 0;
            if (vkEnumeratePhysicalDevices(instance, ref count, null) != 0 || count == 0 || count > 64)
                return result;
            var devices = new IntPtr[count];
            if (vkEnumeratePhysicalDevices(instance, ref count, devices) != 0) return result;
            for (var ordinal = 0; ordinal < count; ordinal++) {
                var device = devices[ordinal];
                Header(output, 1000059001, extension); // VkPhysicalDeviceProperties2
                Header(extension, 1000071004, IntPtr.Zero); // VkPhysicalDeviceIDProperties
                vkGetPhysicalDeviceProperties2(device, output);
                var api = unchecked((uint)Marshal.ReadInt32(output, BodyOffset));
                var kind = Marshal.ReadInt32(output, BodyOffset + 16);
                if (api < Vulkan12 || kind < 0 || kind > 3) continue; // Exclude CPU Vulkan drivers.
                var label = new byte[256]; // VkPhysicalDeviceProperties.deviceName
                Marshal.Copy(IntPtr.Add(output, BodyOffset + 20), label, 0, label.Length);
                var end = Array.IndexOf(label, (byte)0);
                if (end < 1) continue;
                var id = new byte[16]; // VkPhysicalDeviceIDProperties.deviceUUID
                Marshal.Copy(IntPtr.Add(extension, BodyOffset), id, 0, id.Length);
                Header(output, 1000059000, extension); // VkPhysicalDeviceFeatures2
                Header(extension, 49, IntPtr.Zero); // VkPhysicalDeviceVulkan11Features
                vkGetPhysicalDeviceFeatures2(device, output);
                if (Marshal.ReadInt32(extension, BodyOffset) == 0) continue; // storageBuffer16BitAccess
                result.Add(new {
                    ordinal = ordinal,
                    name = Encoding.UTF8.GetString(label, 0, end),
                    uuid = BitConverter.ToString(id).Replace("-", "").ToLowerInvariant()
                });
            }
            return result;
        } finally {
            if (instance != IntPtr.Zero) vkDestroyInstance(instance, IntPtr.Zero);
            Marshal.FreeHGlobal(extension);
            Marshal.FreeHGlobal(output);
            Marshal.FreeHGlobal(app);
            Marshal.FreeHGlobal(name);
        }
    }

    static int Main()
    {
        try {
            Console.OutputEncoding = new UTF8Encoding(false);
            Console.WriteLine(new JavaScriptSerializer().Serialize(Inventory()));
            return 0;
        } catch (DllNotFoundException) {
            return 1;
        } catch (EntryPointNotFoundException) {
            return 1;
        }
    }
}
