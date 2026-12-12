# Makes the game of a process tree take a screenshot, or presses keys in it: posts F2 to its window (no focus, no keyboard input of the desktop)
# and moves the new file of its screenshots folder. The window is looked up on this process's own desktop, so it also works
# on a hidden one, where a process has no MainWindowTitle and PrintWindow is black.
# usage: powershell -NoProfile -File shot.ps1 <root pid> <screenshots folder> <png>   (exit code 1: no game window, 2: no screenshot)
#        powershell -NoProfile -File shot.ps1 <root pid> TAB,ENTER
#        -Request: asks with a file instead of F2 (26.3)
param([int]$Root, [string]$Folder, [string]$File, [switch]$Request)
function Wait-Shot($since) {
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 200
    $new = Get-ChildItem $Folder -Filter *.png -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $since -and $_.Length -gt 0 } | Select-Object -First 1
    if ($new) { Start-Sleep -Milliseconds 500; Move-Item -Force $new.FullName $File; exit 0 }
  }
  exit 2
}
# 26.3: asked for with a file (ShotOnRequest.java).
if ($Request) { $since = Get-Date; New-Item -Force -ItemType File "$Folder/../shot.request" | Out-Null; Wait-Shot $since }
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class GW {
  public delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Each each, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static IntPtr Find(int[] pids) {
    var found = IntPtr.Zero; var set = new HashSet<int>(pids);
    EnumWindows((h, l) => {
      var name = new StringBuilder(64); GetClassName(h, name, 64); uint pid; GetWindowThreadProcessId(h, out pid);
      if ((name.ToString() == "GLFW30" || name.ToString() == "SDL_app") && IsWindowVisible(h) && set.Contains((int)pid)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static void Key(IntPtr h, int key, int scan) {
    PostMessageW(h, 0x100, (IntPtr)key, (IntPtr)(scan << 16 | 1));
    PostMessageW(h, 0x101, (IntPtr)key, (IntPtr)(0xC0000001L | (long)scan << 16));
  }
}
"@
$ids = @($Root)
$all = Get-CimInstance Win32_Process
do { $n = $ids.Count; $ids = @(@($ids) + @($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) | Select-Object -Unique) } while ($ids.Count -ne $n)
$h = [GW]::Find([int[]]$ids)
if ($h -eq [IntPtr]::Zero) { exit 1 }
if (-not $File) {
  foreach ($key in $Folder.Split(',')) { if ($key -eq 'TAB') { [GW]::Key($h, 9, 0x0F) } else { [GW]::Key($h, 13, 0x1C) }; Start-Sleep -Milliseconds 500 }
  exit 0
}
$since = Get-Date
[GW]::Key($h, 0x71, 0x3C)
Wait-Shot $since
