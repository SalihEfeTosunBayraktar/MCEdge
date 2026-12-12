# Q353: while the visible test client runs, moves its window onto the secondary monitor (\\.\DISPLAY1) without activating it
# (marked WS_EX_NOACTIVATE, so it never becomes the foreground window) and samples what the client does to the user's desktop. Only windows of java processes whose command line holds <marker>
# (the temp project folder) are touched. Writes <pidfile> (the game's java PIDs) and, at the stop file, <log>.
# usage: powershell -NoProfile -File window_guard.ps1 <marker> <pidfile> <log> <stopfile>
param([string]$Marker, [string]$PidFile, [string]$Log, [string]$Stop)
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text; using System.Collections.Generic;
public class WG {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct MONITORINFOEX { public int cb; public RECT rcMonitor, rcWork; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string name; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool GetClipCursor(out RECT r);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFOEX i);
  [DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
  // WS_EX_NOACTIVATE: neither a click nor the game itself makes the window the foreground window.
  public static void NoActivate(IntPtr h) { long ex = GetWindowLongPtr(h, -20).ToInt64(); if ((ex & 0x08000000L) == 0) SetWindowLongPtr(h, -20, new IntPtr(ex | 0x08000000L)); }
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  public static List<IntPtr> WindowsOf(uint[] pids) { var set = new HashSet<uint>(pids); var l = new List<IntPtr>(); EnumWindows((h, p) => { uint pid; GetWindowThreadProcessId(h, out pid); if (set.Contains(pid) && IsWindowVisible(h)) { var s = new StringBuilder(256); GetWindowText(h, s, 256); if (s.ToString().StartsWith("Minecraft")) l.Add(h); } return true; }, IntPtr.Zero); return l; }
  public static uint ForegroundPid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }
  public static string MonitorOf(IntPtr h) { var i = new MONITORINFOEX(); i.cb = Marshal.SizeOf(i); GetMonitorInfo(MonitorFromWindow(h, 2), ref i); return i.name + " " + i.rcMonitor.L + "," + i.rcMonitor.T + "," + i.rcMonitor.R + "," + i.rcMonitor.B; }
  public static bool CursorClipped() { RECT r; GetClipCursor(out r); return r.L > GetSystemMetrics(76) || r.T > GetSystemMetrics(77) || r.R < GetSystemMetrics(76) + GetSystemMetrics(78) || r.B < GetSystemMetrics(77) + GetSystemMetrics(79); }
}
"@
[WG]::SetProcessDPIAware() | Out-Null
$samples = 0; $foreground = 0; $clipped = 0; $moved = 0; $cursorInside = 0; $notOnSecondary = 0; $lastMonitor = ""; $lastRect = ""; $pidsWritten = $false; $cursorMoves = 0; $firstForeground = ""
$prev = New-Object WG+POINT; [WG]::GetCursorPos([ref]$prev) | Out-Null
while (-not (Test-Path $Stop)) {
  $samples++
  $pids = @(Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like "*$Marker*" -and $_.CommandLine -notmatch 'GradleDaemon' } | ForEach-Object { [uint32]$_.ProcessId })
  foreach ($h in [WG]::WindowsOf([uint32[]]$pids)) {
    [WG]::NoActivate($h)
    $r = New-Object WG+RECT; [WG]::GetWindowRect($h, [ref]$r) | Out-Null
    $mon = [WG]::MonitorOf($h)
    if ($mon -notmatch 'DISPLAY1') {
      $notOnSecondary++
      # -1920 is the left edge of DISPLAY1; 0x0015 = SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE
      if ([WG]::SetWindowPos($h, [IntPtr]::Zero, -1920 + 60, 60, 0, 0, 0x0015)) { $moved++ }
    }
    $lastMonitor = $mon; $lastRect = "$($r.L),$($r.T),$($r.R),$($r.B)"
    $c = New-Object WG+POINT; [WG]::GetCursorPos([ref]$c) | Out-Null
    if ($c.X -ge $r.L -and $c.X -le $r.R -and $c.Y -ge $r.T -and $c.Y -le $r.B) { $cursorInside++ }
    if (-not $pidsWritten) { ($pids -join ",") | Set-Content -Path $PidFile; $pidsWritten = $true }
  }
  if ($pids -contains [WG]::ForegroundPid()) { $foreground++; if (-not $firstForeground) { $firstForeground = "sample $samples at $(Get-Date -Format HH:mm:ss)" } }
  if ([WG]::CursorClipped()) { $clipped++ }
  $cur = New-Object WG+POINT; [WG]::GetCursorPos([ref]$cur) | Out-Null
  if ($cur.X -ne $prev.X -or $cur.Y -ne $prev.Y) { $cursorMoves++ }
  $prev = $cur
  Start-Sleep -Milliseconds 200
}
"samples=$samples gameForeground=$foreground firstForeground=[$firstForeground] cursorClipped=$clipped windowMoves=$moved samplesNotOnDisplay1=$notOnSecondary cursorInsideGameWindow=$cursorInside cursorSampleChanges=$cursorMoves lastMonitor=[$lastMonitor] lastRect=[$lastRect]" | Set-Content -Path $Log
