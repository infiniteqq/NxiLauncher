// The Windows calls behind window-helper.ps1: windows for the overlay and fullscreen games,
// volume keys, and the controller's Home button (which a page cannot read while a game is in front).
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class NxiWindows {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }
  delegate bool EnumProc(IntPtr window, IntPtr data);

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int length);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr window, int index, int value);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int dx, int dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

  // Positions are wanted in real screen pixels, also with several screens at different scaling.
  public static void SetAware() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch (EntryPointNotFoundException) { }
    SetProcessDPIAware();
  }

  public static string Foreground() {
    IntPtr window = GetForegroundWindow();
    Rect r; GetWindowRect(window, out r);
    return window.ToInt64() + " " + r.Left + " " + r.Top + " " + r.Right + " " + r.Bottom;
  }

  // Windows lets the program that sent the latest input choose the window in front. A mouse
  // movement of zero distance counts as input and changes nothing.
  public static bool Focus(IntPtr window) {
    if (IsIconic(window)) ShowWindow(window, 9);
    for (int attempt = 0; attempt < 3; attempt++) {
      mouse_event(0x0001, 0, 0, 0, UIntPtr.Zero);
      SetForegroundWindow(window);
      for (int wait = 0; wait < 5; wait++) {
        if (GetForegroundWindow() == window) return true;
        Thread.Sleep(10);
      }
    }
    return false;
  }

  // Resizing a game while it is still starting up can crash it, so a new window is left alone first.
  const int SettleMilliseconds = 4000;
  static readonly Dictionary<IntPtr, DateTime> firstSeen = new Dictionary<IntPtr, DateTime>();

  // Makes the main window of a game, or of anything it started, cover its screen without a border.
  //   none: no window yet   waiting: a splash or small window   filled: just changed   full: covers the screen
  public static string Fill(int root) {
    HashSet<int> processes = NxiProcesses.Tree(root);
    IntPtr best = IntPtr.Zero; long largest = 0;
    EnumWindows(delegate (IntPtr window, IntPtr data) {
      uint process; GetWindowThreadProcessId(window, out process);
      if (!processes.Contains((int)process) || !IsWindowVisible(window) || IsIconic(window)) return true;
      StringBuilder name = new StringBuilder(256); GetClassName(window, name, 256);
      if (name.ToString() == "ConsoleWindowClass") return true;
      Rect r; GetWindowRect(window, out r);
      long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
      if (area > largest) { largest = area; best = window; }
      return true;
    }, IntPtr.Zero);
    if (best == IntPtr.Zero) return "none";

    Rect rect; GetWindowRect(best, out rect);
    MonitorInfo info = new MonitorInfo(); info.Size = Marshal.SizeOf(typeof(MonitorInfo));
    if (!GetMonitorInfo(MonitorFromWindow(best, 2), ref info)) return "none";
    Rect screen = info.Monitor;
    const int Caption = 0x00C00000, Border = 0x00040000, MinimiseBox = 0x00020000, MaximiseBox = 0x00010000, SystemMenu = 0x00080000;
    int style = GetWindowLong(best, -16);
    bool framed = (style & Caption) == Caption || (style & Border) != 0;
    bool covers = rect.Left <= screen.Left && rect.Top <= screen.Top && rect.Right >= screen.Right && rect.Bottom >= screen.Bottom;
    if (covers && !framed) return "full";
    // A window without a frame that is smaller than the screen is usually a splash picture.
    if (!framed || rect.Right - rect.Left < 400 || rect.Bottom - rect.Top < 300) return "waiting";
    DateTime since;
    if (!firstSeen.TryGetValue(best, out since)) firstSeen[best] = since = DateTime.UtcNow;
    if ((DateTime.UtcNow - since).TotalMilliseconds < SettleMilliseconds) return "waiting";
    if (IsZoomed(best)) ShowWindow(best, 9);
    SetWindowLong(best, -16, style & ~(Caption | Border | MinimiseBox | MaximiseBox | SystemMenu));
    SetWindowPos(best, IntPtr.Zero, screen.Left, screen.Top, screen.Right - screen.Left, screen.Bottom - screen.Top, 0x0020 | 0x0040);
    return "filled";
  }

  // The keyboard's volume keys, so Windows shows its usual volume display.
  public static bool Volume(string change) {
    byte key = change == "up" ? (byte)0xAF : change == "down" ? (byte)0xAE : change == "mute" ? (byte)0xAD : (byte)0;
    if (key == 0) return false;
    keybd_event(key, 0, 0, UIntPtr.Zero); keybd_event(key, 0, 2, UIntPtr.Zero);
    return true;
  }
}

public static class NxiProcesses {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Entry {
    public uint Size, Usage, Id; public IntPtr Heap; public uint Module, Threads, Parent; public int Priority; public uint Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
  }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint process);
  [DllImport("kernel32.dll", EntryPoint = "Process32FirstW")] static extern bool First(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32.dll", EntryPoint = "Process32NextW")] static extern bool Next(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

  // A process and everything started by it.
  public static HashSet<int> Tree(int root) {
    List<int[]> all = new List<int[]>();
    IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
    Entry entry = new Entry(); entry.Size = (uint)Marshal.SizeOf(typeof(Entry));
    for (bool more = First(snapshot, ref entry); more; more = Next(snapshot, ref entry)) all.Add(new int[] { (int)entry.Id, (int)entry.Parent });
    CloseHandle(snapshot);
    HashSet<int> found = new HashSet<int>(); found.Add(root);
    for (bool grew = true; grew; ) {
      grew = false;
      foreach (int[] pair in all) if (found.Contains(pair[1]) && found.Add(pair[0])) grew = true;
    }
    return found;
  }
}

// Watches for the Home button and writes "event home" when it is pressed. Xbox-type controllers
// are read through XInput; PlayStation and other PC gamepads send their reports as HID devices.
public static class NxiPads {
  [StructLayout(LayoutKind.Sequential)] struct XPad { public ushort Buttons; public byte LeftTrigger, RightTrigger; public short LeftX, LeftY, RightX, RightY; }
  [StructLayout(LayoutKind.Sequential)] struct XState { public uint Packet; public XPad Pad; }
  // The unnamed export 100 also reports the Guide button.
  [DllImport("xinput1_4.dll", EntryPoint = "#100")] static extern uint XInputGetStateEx(uint index, out XState state);

  [StructLayout(LayoutKind.Sequential)] struct Registration { public ushort Page, Usage; public uint Flags; public IntPtr Target; }
  [DllImport("user32.dll")] static extern bool RegisterRawInputDevices(Registration[] devices, uint count, uint size);
  [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr input, uint command, IntPtr data, ref uint size, uint headerSize);
  [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW")] static extern int GetRawInputDeviceInfo(IntPtr device, uint command, IntPtr data, ref uint size);
  [StructLayout(LayoutKind.Sequential)] struct ListEntry { public IntPtr Device; public uint Type; }
  [DllImport("user32.dll")] static extern int GetRawInputDeviceList([Out] ListEntry[] list, ref uint count, uint size);
  [DllImport("hid.dll")] static extern int HidP_GetUsages(int reportType, ushort page, ushort collection, [Out] ushort[] usages, ref uint count, IntPtr preparsed, IntPtr report, uint length);

  const ushort HomeUsage = 13; // The 13th button on PlayStation, Switch Pro and most PC gamepads.

  class Device { public bool Watched; public IntPtr Preparsed; public bool Down; public string Id = ""; }
  static readonly Dictionary<IntPtr, Device> devices = new Dictionary<IntPtr, Device>();

  static void Home() { Console.Out.WriteLine("event home"); Console.Out.Flush(); }

  public static void Start() {
    Thread xinput = new Thread(PollXInput); xinput.IsBackground = true; xinput.Start();
    Thread raw = new Thread(delegate () { Listener listener = new Listener(); Application.Run(); GC.KeepAlive(listener); });
    raw.IsBackground = true; raw.SetApartmentState(ApartmentState.STA); raw.Start();
  }

  static void PollXInput() {
    bool[] connected = new bool[4], down = new bool[4];
    for (int tick = 0; ; tick++) {
      for (uint index = 0; index < 4; index++) {
        // Asking about empty slots is slow, so they are only checked now and then.
        if (!connected[index] && tick % 80 != 0) continue;
        XState state;
        try { connected[index] = XInputGetStateEx(index, out state) == 0; }
        catch (DllNotFoundException) { return; }
        catch (EntryPointNotFoundException) { return; }
        // Guide, or View and Menu together for controllers where Windows keeps Guide to itself.
        bool now = connected[index] && ((state.Pad.Buttons & 0x0400) != 0 || (state.Pad.Buttons & 0x0030) == 0x0030);
        if (now && !down[index]) Home();
        down[index] = now;
      }
      Thread.Sleep(25);
    }
  }

  static string Name(IntPtr handle) {
    uint length = 0; GetRawInputDeviceInfo(handle, 0x20000007, IntPtr.Zero, ref length);
    if (length == 0) return "";
    IntPtr text = Marshal.AllocHGlobal((int)length * 2 + 2);
    try { return GetRawInputDeviceInfo(handle, 0x20000007, text, ref length) > 0 ? Marshal.PtrToStringUni(text).ToUpperInvariant() : ""; }
    finally { Marshal.FreeHGlobal(text); }
  }

  static Device Describe(IntPtr handle) {
    Device device;
    if (devices.TryGetValue(handle, out device)) return device;
    device = new Device();
    devices[handle] = device;
    string name = Name(handle);
    // XInput controllers (marked IG_) are handled above.
    if (name == "" || name.Contains("IG_")) return device;
    uint infoSize = 32;
    IntPtr info = Marshal.AllocHGlobal(32);
    try {
      Marshal.WriteInt32(info, 32);
      if (GetRawInputDeviceInfo(handle, 0x2000000b, info, ref infoSize) <= 0 || Marshal.ReadInt32(info, 4) != 2) return device;
      int vendor = Marshal.ReadInt32(info, 8), product = Marshal.ReadInt32(info, 12);
      int page = (ushort)Marshal.ReadInt16(info, 20), usage = (ushort)Marshal.ReadInt16(info, 22);
      // Any gamepad; joysticks only from makers of gamepads, as flight sticks have other buttons there.
      bool known = vendor == 0x054C || vendor == 0x057E || vendor == 0x2563;
      if (page != 1 || !(usage == 5 || (usage == 4 && known))) return device;
      device.Id = vendor.ToString("X4") + ":" + product.ToString("X4");
    } finally { Marshal.FreeHGlobal(info); }
    uint size = 0; GetRawInputDeviceInfo(handle, 0x20000005, IntPtr.Zero, ref size);
    if (size == 0) return device;
    device.Preparsed = Marshal.AllocHGlobal((int)size);
    device.Watched = GetRawInputDeviceInfo(handle, 0x20000005, device.Preparsed, ref size) > 0;
    return device;
  }

  // The HID gamepads being watched, for checking.
  public static string List() {
    uint count = 0, size = (uint)Marshal.SizeOf(typeof(ListEntry));
    GetRawInputDeviceList(null, ref count, size);
    ListEntry[] list = new ListEntry[count];
    GetRawInputDeviceList(list, ref count, size);
    List<string> found = new List<string>();
    lock (devices) foreach (ListEntry entry in list) { if (entry.Type != 2) continue; Device d = Describe(entry.Device); if (d.Watched) found.Add(d.Id); }
    return found.Count == 0 ? "none" : string.Join(",", found.ToArray());
  }

  static void Read(IntPtr input) {
    uint header = (uint)(8 + 2 * IntPtr.Size), size = 0;
    GetRawInputData(input, 0x10000003, IntPtr.Zero, ref size, header);
    if (size < header + 8) return;
    IntPtr data = Marshal.AllocHGlobal((int)size);
    try {
      if (GetRawInputData(input, 0x10000003, data, ref size, header) != size || Marshal.ReadInt32(data) != 2) return;
      Device device;
      lock (devices) device = Describe(Marshal.ReadIntPtr(data, 8));
      if (!device.Watched) return;
      int length = Marshal.ReadInt32(data, (int)header), reports = Marshal.ReadInt32(data, (int)header + 4);
      for (int index = 0; index < reports; index++) {
        IntPtr report = IntPtr.Add(data, (int)header + 8 + index * length);
        ushort[] usages = new ushort[64]; uint pressed = 64;
        if (HidP_GetUsages(0, 9, 0, usages, ref pressed, device.Preparsed, report, (uint)length) != 0x00110000) continue;
        bool now = Array.IndexOf(usages, HomeUsage, 0, (int)pressed) >= 0;
        if (now && !device.Down) Home();
        device.Down = now;
      }
    } finally { Marshal.FreeHGlobal(data); }
  }

  class Listener : NativeWindow {
    public Listener() {
      CreateParams place = new CreateParams(); place.Parent = new IntPtr(-3); // A window that only receives messages.
      CreateHandle(place);
      Registration[] wanted = new Registration[2];
      for (int index = 0; index < 2; index++) {
        wanted[index].Page = 1; wanted[index].Usage = (ushort)(index == 0 ? 4 : 5);
        wanted[index].Flags = 0x100; // Also while other programs are in front.
        wanted[index].Target = Handle;
      }
      RegisterRawInputDevices(wanted, 2, (uint)Marshal.SizeOf(typeof(Registration)));
    }
    protected override void WndProc(ref Message message) {
      if (message.Msg == 0x00FF) try { Read(message.LParam); } catch (Exception) { }
      base.WndProc(ref message);
    }
  }
}
