# A plain window for the cover tests: -Mode max (ordinary window, maximized), maxtop (the same, always on top:
# it goes over top-layer widgets whatever else is on screen) or full (borderless, whole monitor).
param([string]$Mode = "max")
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class FG { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }
"@
$f = New-Object System.Windows.Forms.Form
$f.Text = "cover-measure-$Mode"
$f.BackColor = [System.Drawing.Color]::FromArgb(40,40,40)
if ($Mode -eq "full") {
  $f.FormBorderStyle = "None"; $f.StartPosition = "Manual"
  $f.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
} else { $f.WindowState = "Maximized"; $f.TopMost = ($Mode -eq "maxtop") }
$f.Add_Shown({ [FG]::keybd_event(0x12,0,0,[UIntPtr]::Zero); [FG]::keybd_event(0x12,0,2,[UIntPtr]::Zero); $f.Activate(); [void][FG]::SetForegroundWindow($f.Handle) })
[System.Windows.Forms.Application]::Run($f)
