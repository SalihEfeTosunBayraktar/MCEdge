# Samples once a second while the hidden client runs: a visible Minecraft window on the user's desktop, a Java process
# in the foreground, or a clipped cursor would each count as a violation.
# usage: powershell -NoProfile -File focus_watch.ps1 <log file> <stop file>
param([string]$Log, [string]$Stop)
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class FocusWatch {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetClipCursor(out RECT r);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  public static int MinecraftWindows() { int n = 0; EnumWindows((h, p) => { if (!IsWindowVisible(h)) return true; var s = new StringBuilder(256); GetWindowText(h, s, 256); if (s.ToString().StartsWith("Minecraft")) n++; return true; }, IntPtr.Zero); return n; }
  public static uint ForegroundPid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }
  public static bool CursorClipped() { RECT r; GetClipCursor(out r); return r.L > GetSystemMetrics(76) || r.T > GetSystemMetrics(77) || r.R < GetSystemMetrics(76) + GetSystemMetrics(78) || r.B < GetSystemMetrics(77) + GetSystemMetrics(79); }
}
"@
$samples = 0; $windows = 0; $foreground = 0; $clipped = 0
while (-not (Test-Path $Stop)) {
  $samples++
  if ([FocusWatch]::MinecraftWindows() -gt 0) { $windows++ }
  $process = Get-Process -Id ([FocusWatch]::ForegroundPid()) -ErrorAction SilentlyContinue
  if ($process -and $process.ProcessName -match '^javaw?$') { $foreground++ }
  if ([FocusWatch]::CursorClipped()) { $clipped++ }
  Start-Sleep -Seconds 1
}
"samples=$samples minecraftWindows=$windows javaForeground=$foreground cursorClipped=$clipped" | Set-Content -Path $Log
