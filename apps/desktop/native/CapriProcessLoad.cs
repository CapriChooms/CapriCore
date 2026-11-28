// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class CapriProcessLoad
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ProcessEntry
    {
        internal uint Size, Usage;
        internal int Pid;
        internal IntPtr Heap;
        internal uint Module, Threads;
        internal int Parent, Priority;
        internal uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] internal string Image;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryCounters
    {
        internal uint Size, PageFaults;
        internal UIntPtr PeakWorkingSet, WorkingSet, PeakPagedPool, PagedPool,
            PeakNonPagedPool, NonPagedPool, Commit, PeakCommit, PrivateCommit,
            PrivateWorkingSet, SharedCommit;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RawCounterItem
    {
        internal IntPtr Name;
        internal uint Status, TimeLow, TimeHigh;
        internal long Value, SecondValue;
        internal uint Count;
    }

    [DllImport("kernel32.dll")] private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")] private static extern bool GetProcessTimes(IntPtr process, out long start, out long exit, out long kernel, out long user);
    [DllImport("psapi.dll")] private static extern bool GetProcessMemoryInfo(IntPtr process, ref MemoryCounters counters, uint size);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] private static extern uint PdhOpenQueryW(string source, IntPtr data, out IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
    private static extern uint PdhAddEnglishCounterW(IntPtr query, string name, IntPtr data, out IntPtr counter);
    [DllImport("pdh.dll")] private static extern uint PdhCollectQueryData(IntPtr query);
    [DllImport("pdh.dll")] private static extern uint PdhCloseQuery(IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
    private static extern uint PdhGetRawCounterArrayW(IntPtr counter, ref uint size, out uint count, IntPtr items);

    private sealed class OwnedProcess
    {
        internal int Id, Parent;
        internal long Started, CpuTicks;
        internal long? Ram, WorkingSet;
        internal string Image;
    }

    private static OwnedProcess ReadProcess(int pid, int parent, StringBuilder image)
    {
        IntPtr process = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (process == IntPtr.Zero) return null;
        try
        {
            long started, exited, kernel, user;
            if (!GetProcessTimes(process, out started, out exited, out kernel, out user)) return null;
            image.Clear();
            int capacity = image.Capacity;
            string path = QueryFullProcessImageNameW(process, 0, image, ref capacity) ? image.ToString() : null;
            var memory = new MemoryCounters { Size = (uint)Marshal.SizeOf(typeof(MemoryCounters)) };
            bool measured = GetProcessMemoryInfo(process, ref memory, memory.Size);
            long? workingSet = measured ? (long?)memory.WorkingSet.ToUInt64() : null;
            // Older Windows may only populate the EX fields. A zero private
            // reading on a resident process is left unknown in that case.
            ulong privateSet = memory.PrivateWorkingSet.ToUInt64();
            return new OwnedProcess {
                Id = pid, Parent = parent, Started = started, CpuTicks = kernel + user,
                WorkingSet = workingSet,
                Ram = measured && (privateSet != 0 || workingSet == 0) ? (long?)privateSet : null,
                Image = path
            };
        }
        finally { CloseHandle(process); }
    }

    private static bool InInstall(OwnedProcess process, string root)
    {
        return process.Image != null && process.Image.StartsWith(root, StringComparison.OrdinalIgnoreCase);
    }

    private static Dictionary<int, OwnedProcess> ProcessTree(int rootPid, string root, Dictionary<int, long> anchors)
    {
        var image = new StringBuilder(32768);
        var parents = new Dictionary<int, int>();
        IntPtr snapshot = CreateToolhelp32Snapshot(2, 0); // TH32CS_SNAPPROCESS
        if (snapshot == new IntPtr(-1)) throw new InvalidOperationException();
        try
        {
            var entry = new ProcessEntry { Size = (uint)Marshal.SizeOf(typeof(ProcessEntry)) };
            if (!Process32FirstW(snapshot, ref entry)) throw new InvalidOperationException();
            do { parents[entry.Pid] = entry.Parent; } while (Process32NextW(snapshot, ref entry));
        }
        finally { CloseHandle(snapshot); }

        int parentId;
        parents.TryGetValue(rootPid, out parentId);
        var main = ReadProcess(rootPid, parentId, image);
        if (main == null) throw new InvalidOperationException();
        var owned = new Dictionary<int, OwnedProcess> { { rootPid, main } };
        int self = Process.GetCurrentProcess().Id;
        var children = parents.ToLookup(pair => pair.Value, pair => pair.Key);
        var queue = new Queue<OwnedProcess>();
        queue.Enqueue(main);
        foreach (var anchor in anchors)
        {
            if (anchor.Key == self || owned.ContainsKey(anchor.Key) || !parents.TryGetValue(anchor.Key, out parentId)) continue;
            var process = ReadProcess(anchor.Key, parentId, image);
            if (process == null || (anchor.Value != 0 ? process.Started != anchor.Value :
                process.Parent != rootPid || process.Started < main.Started)) continue;
            owned.Add(process.Id, process);
            queue.Enqueue(process);
        }
        while (queue.Count != 0)
        {
            var parent = queue.Dequeue();
            foreach (int pid in children[parent.Id])
            {
                if (pid == self || owned.ContainsKey(pid)) continue;
                var child = ReadProcess(pid, parent.Id, image);
                if (child == null || child.Started < parent.Started ||
                    (!InInstall(child, root) && (anchors.Count == 0 || !IsRuntimeChild(child)))) continue;
                owned.Add(pid, child);
                queue.Enqueue(child);
            }
        }
        // Include Capri's own launcher/CLI ancestors. Never follow their other children.
        var current = main;
        while (parents.TryGetValue(current.Id, out parentId) && !owned.ContainsKey(parentId))
        {
            int grandparent;
            parents.TryGetValue(parentId, out grandparent);
            var parent = ReadProcess(parentId, grandparent, image);
            if (parent == null || !InInstall(parent, root) || parent.Started > current.Started) break;
            owned.Add(parentId, parent);
            current = parent;
        }
        return owned;
    }

    private static bool IsRuntimeChild(OwnedProcess process)
    {
        // A venv may start the system Python executable. Do not adopt browsers or
        // applications launched on behalf of the user.
        string name = Path.GetFileName(process.Image);
        return String.Equals(name, "python.exe", StringComparison.OrdinalIgnoreCase) ||
            String.Equals(name, "pythonw.exe", StringComparison.OrdinalIgnoreCase) ||
            String.Equals(name, "llama-server.exe", StringComparison.OrdinalIgnoreCase) ||
            String.Equals(name, "ollama.exe", StringComparison.OrdinalIgnoreCase);
    }

    private static readonly Regex GpuInstance = new Regex(
        @"^pid_(\d+)_luid_(0x[0-9a-f]{8}_0x[0-9a-f]{8})_phys_(\d+)$", RegexOptions.IgnoreCase);
    private sealed class GpuUsage { public int pid; public string adapter; public long bytes; }

    private static GpuUsage[] DedicatedGpuBytes(IntPtr counter, Dictionary<int, OwnedProcess> owned)
    {
        uint size = 0, count;
        uint status = PdhGetRawCounterArrayW(counter, ref size, out count, IntPtr.Zero);
        if (status == 0 && count == 0) return new GpuUsage[0];
        if (status != 0x800007D2 || size == 0 || size > 4 * 1024 * 1024) return null;
        IntPtr buffer = Marshal.AllocHGlobal((int)size);
        try
        {
            if (PdhGetRawCounterArrayW(counter, ref size, out count, buffer) != 0) return null;
            var usage = new List<GpuUsage>();
            int stride = Marshal.SizeOf(typeof(RawCounterItem));
            if (count > size / stride) return null;
            for (int i = 0; i < count; i++)
            {
                var item = (RawCounterItem)Marshal.PtrToStructure(IntPtr.Add(buffer, i * stride), typeof(RawCounterItem));
                if (item.Status > 1 || item.Value < 0) continue;
                var match = GpuInstance.Match(Marshal.PtrToStringUni(item.Name) ?? "");
                int pid;
                if (match.Success && int.TryParse(match.Groups[1].Value, out pid) && owned.ContainsKey(pid))
                    usage.Add(new GpuUsage { pid = pid, adapter = match.Groups[2].Value.ToLowerInvariant(), bytes = item.Value });
            }
            return usage.ToArray();
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }

    private static Dictionary<int, long> ReadAnchors(string request)
    {
        var anchors = new Dictionary<int, long>();
        foreach (string row in request.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            var fields = row.Split(':');
            int pid;
            long started;
            if (fields.Length != 2 || !Int32.TryParse(fields[0], out pid) || pid <= 0 ||
                !Int64.TryParse(fields[1], out started) || started < 0 || anchors.Count >= 16)
                throw new InvalidDataException();
            anchors[pid] = started;
        }
        return anchors;
    }

    private static int Main(string[] args)
    {
        int pid;
        if (args.Length != 2 || !int.TryParse(args[0], out pid) || pid <= 0) return 2;
        IntPtr query = IntPtr.Zero;
        try
        {
            string root = Path.GetFullPath(args[1]).TrimEnd('\\') + "\\";
            var serializer = new JavaScriptSerializer();
            IntPtr counter = IntPtr.Zero;
            if (PdhOpenQueryW(null, IntPtr.Zero, out query) == 0)
                PdhAddEnglishCounterW(query, @"\GPU Process Memory(*)\Dedicated Usage", IntPtr.Zero, out counter);
            string request;
            while ((request = Console.ReadLine()) != null)
            {
                bool detailed = request == "details" || request.StartsWith("details ", StringComparison.Ordinal);
                if (!detailed && request != "sample" || request.Length > 512) return 2;
                var anchors = ReadAnchors(detailed ? request.Substring(7) : "");
                var owned = ProcessTree(pid, root, anchors);
                var gpu = counter != IntPtr.Zero && PdhCollectQueryData(query) == 0 ? DedicatedGpuBytes(counter, owned) : null;
                if (detailed)
                {
                    Console.WriteLine(serializer.Serialize(new {
                        processes = owned.Values.Take(512).Select(p => new {
                            pid = p.Id, parent = p.Parent, started = p.Started.ToString(),
                            image = p.Image != null && InInstall(p, root) ? p.Image.Substring(root.Length) : Path.GetFileName(p.Image),
                            ram = p.Ram, workingSet = p.WorkingSet
                        }),
                        gpu,
                        truncated = owned.Count > 512
                    }));
                    continue;
                }
                var processes = owned.Values.Select(p => new { pid = p.Id, started = p.Started.ToString(), cpuMs = p.CpuTicks / 10000.0 });
                Console.WriteLine(serializer.Serialize(new {
                    processes,
                    ramBytes = owned.Values.All(p => p.Ram.HasValue) ? owned.Values.Sum(p => p.Ram) : null,
                    vramBytes = gpu == null ? (long?)null : gpu.Sum(item => item.bytes)
                }));
            }
            return 0;
        }
        catch { return 1; }
        finally { if (query != IntPtr.Zero) PdhCloseQuery(query); }
    }
}
