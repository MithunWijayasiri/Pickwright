# Real mouse, keyboard and clipboard for chrome.js. One command per stdin line, one reply per stdout line.
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class U {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int x, y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, I[] i, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref P p);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  // Win32 INPUT, x64 layout: mouse and keyboard fields share the union at offset 8.
  [StructLayout(LayoutKind.Explicit, Size = 40)] public struct I {
    [FieldOffset(0)] public uint type;
    [FieldOffset(8)] public int dx; [FieldOffset(12)] public int dy; [FieldOffset(20)] public uint mouseFlags;
    [FieldOffset(8)] public ushort key; [FieldOffset(12)] public uint keyFlags;
  }
  // One SendInput call is atomic: the user's own mouse and keys cannot land between its events.
  static void Send(I[] events) {
    if (SendInput((uint)events.Length, events, 40) != events.Length) throw new Exception("SendInput was blocked");
  }
  static I Mouse(int x, int y, uint flags) {
    int left = GetSystemMetrics(76), top = GetSystemMetrics(77), w = GetSystemMetrics(78), h = GetSystemMetrics(79);
    I i = new I();
    i.dx = (int)(((x - left) * 65536L + 32768) / w);
    i.dy = (int)(((y - top) * 65536L + 32768) / h);
    i.mouseFlags = 0xC000 | flags;
    return i;
  }
  public static void Move(int x, int y) { Send(new[] { Mouse(x, y, 1) }); }
  public static void Click(int x, int y) { Send(new[] { Mouse(x, y, 1), Mouse(x, y, 3), Mouse(x, y, 5) }); }
  public static void Keys(ushort[] keys) {
    I[] events = new I[keys.Length * 2];
    for (int n = 0; n < keys.Length; n++) {
      events[n].type = 1; events[n].key = keys[n];
      I up = new I(); up.type = 1; up.key = keys[n]; up.keyFlags = 2;
      events[events.Length - 1 - n] = up;
    }
    Send(events);
  }
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr data);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  // Not Set-Clipboard: it makes this script the clipboard owner, and Chrome's next copy hangs waiting for it.
  public static void SetClipboard(string text) {
    for (int n = 0; !OpenClipboard(IntPtr.Zero); n++) {
      if (n == 20) throw new Exception("clipboard is in use by another program");
      System.Threading.Thread.Sleep(50);
    }
    try {
      EmptyClipboard();
      if (text.Length > 0 && SetClipboardData(13, Marshal.StringToHGlobalUni(text)) == IntPtr.Zero) throw new Exception("clipboard write failed");
    } finally { CloseClipboard(); }
  }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
}
'@
[void][U]::SetProcessDPIAware()
$zero = [IntPtr]::Zero
$chromePid = 0

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split(' ')
  $reply = 'ok'
  try {
    switch ($a[0]) {
      'attach' {
        $chromePid = [uint32]$a[1]
        $h = $zero
        for ($i = 0; $i -lt 50 -and $h -eq $zero; $i++) {
          $h = (Get-Process -Id $chromePid).MainWindowHandle
          if ($h -eq $zero) { Start-Sleep -Milliseconds 100 }
        }
        if ($h -eq $zero) { throw 'Chrome window not found' }
        # Topmost, so another window cannot cover it and receive the clicks.
        [void][U]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 3)
        $r = New-Object U+R
        $p = New-Object U+P
        [void][U]::GetClientRect($h, [ref]$r)
        [void][U]::ClientToScreen($h, [ref]$p)
        $reply = "$($p.x) $($p.y) $($r.r) $($r.b)"
      }
      'click' {
        $p = New-Object U+P
        $p.x = [int]$a[1]
        $p.y = [int]$a[2]
        if ([U]::Pid([U]::WindowFromPoint($p)) -ne $chromePid) { throw 'click target is not the test Chrome window' }
        $before = New-Object U+P
        [void][U]::GetCursorPos([ref]$before)
        [U]::Click($p.x, $p.y)
        Start-Sleep -Milliseconds 60
        [void][U]::SetCursorPos($before.x, $before.y)
      }
      'move' { [U]::Move([int]$a[1], [int]$a[2]) }
      'keys' {
        if ([U]::Pid([U]::GetForegroundWindow()) -ne $chromePid) { throw 'test Chrome window lost focus; rerun' }
        [U]::Keys([uint16[]]$a[1].Split(','))
      }
      'get' {
        $data = [Windows.Forms.Clipboard]::GetDataObject()
        if ($data -and $data.GetFormats().Count -and -not [Windows.Forms.Clipboard]::ContainsText()) {
          throw 'clipboard holds non-text content that cannot be restored'
        }
        $reply = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Windows.Forms.Clipboard]::GetText()))
      }
      'set' {
        $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[1]))
        [U]::SetClipboard($text)
      }
    }
  } catch {
    $reply = 'ERR ' + $_.Exception.Message.Replace("`r", '').Replace("`n", ' ')
  }
  [Console]::Out.WriteLine($reply)
}
