import json
import os
import struct
import subprocess
import sys
import threading

# Ensure sibling import works regardless of working directory
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bunny_overlay import run_bunny_overlay, run_bunny_break_overlay


def read_message():
    raw_length = sys.stdin.buffer.read(4)
    if not raw_length or len(raw_length) < 4:
        return None
    message_length = struct.unpack("<I", raw_length)[0]
    message = sys.stdin.buffer.read(message_length).decode("utf-8")
    return json.loads(message)


def send_message(payload: dict) -> None:
    encoded = json.dumps(payload).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


def find_chrome_tab_via_uia(target_title: str, preview_only: bool, win_left: int = 0, win_top: int = 0):
    """Locate the exact Chrome TabItem (and its Close button if exposed) via Windows UIAutomation."""
    ps_script = r"""
param($TitleHint, $RequireInsta, $HintWinLeft, $HintWinTop)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$rootRect = $root.Current.BoundingRectangle
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, "Chrome_WidgetWin_1")
$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
$tabCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
$btnCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)

$best = $null
$bestScore = 1e12
foreach ($w in $wins) {
  $wr = $w.Current.BoundingRectangle
  if ($wr.IsEmpty -or $wr.Width -lt 100 -or $wr.Height -lt 100 -or $wr.Left -lt -10000) { continue }
  $winDist = [Math]::Abs($wr.Left - [double]$HintWinLeft) + [Math]::Abs($wr.Top - [double]$HintWinTop)
  $tabs = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
  foreach ($t in $tabs) {
    if ($t.Current.IsOffscreen) { continue }
    $name = [string]$t.Current.Name
    $r = $t.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -le 5 -or $r.Height -le 5) { continue }
    $isMatch = $false
    if ($RequireInsta -eq "1") {
      if ($name -match "Instagram") { $isMatch = $true }
    } elseif ($TitleHint -and $name.IndexOf($TitleHint, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
      $isMatch = $true
    }
    if ($isMatch) {
      $closeX = $null
      $closeY = $null
      $btns = $t.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
      foreach ($b in $btns) {
        $br = $b.Current.BoundingRectangle
        if (-not $br.IsEmpty -and $br.Width -gt 4 -and $br.Height -gt 4) {
          $bname = [string]$b.Current.Name
          if ($bname -match "Close" -or $br.Left -gt ($r.Left + $r.Width * 0.55)) {
            $closeX = [double]($br.Left + $br.Width * 0.5)
            $closeY = [double]($br.Top + $br.Height * 0.5)
            break
          }
        }
      }
      if ($winDist -lt $bestScore) {
        $bestScore = $winDist
        $best = @{
          uiaW = [double]$rootRect.Width
          uiaH = [double]$rootRect.Height
          left = [double]$r.Left
          top = [double]$r.Top
          width = [double]$r.Width
          height = [double]$r.Height
          closeX = $closeX
          closeY = $closeY
          name = $name
        }
      }
      break
    }
  }
}
if ($best) { $best | ConvertTo-Json -Compress }
"""
    try:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        res = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                ps_script,
                target_title or "",
                "0" if preview_only else "1",
                str(win_left),
                str(win_top),
            ],
            capture_output=True,
            text=True,
            timeout=1.4,
            creationflags=creationflags,
        )
        out = (res.stdout or "").strip()
        if out.startswith("{"):
            return json.loads(out)
    except Exception:
        pass
    return None


def main() -> None:
    msg = read_message()
    if not msg:
        return

    action = msg.get("action")
    if action == "ping":
        send_message({"ok": True, "version": "1.2"})
        return

    if action == "close_tab_bunny":
        preview_only = bool(msg.get("previewOnly", False))
        tab_title = str(msg.get("tabTitle", "Instagram"))
        win_left = int(msg.get("winLeft", 0))
        win_top = int(msg.get("winTop", 0))

        def resolve_uia():
            return find_chrome_tab_via_uia(tab_title, preview_only, win_left, win_top)

        def notify_paw_touched():
            send_message({"event": "paw_touched"})

        run_bunny_overlay(
            tab_x=int(msg.get("tabX", 500)),
            tab_y=int(msg.get("tabY", 22)),
            win_left=win_left,
            win_top=win_top,
            win_width=int(msg.get("winWidth", 1280)),
            win_height=int(msg.get("winHeight", 800)),
            count=int(msg.get("count", 0)),
            uia_rect=None,
            uia_resolver=resolve_uia,
            on_paw_touch=notify_paw_touched,
        )
        return

    if action == "break_roam_bunny":
        stop_event = threading.Event()

        def watch_stdin_stop():
            while not stop_event.is_set():
                try:
                    cmd = read_message()
                    if cmd is None or cmd.get("action") == "stop_break":
                        stop_event.set()
                        break
                except Exception:
                    stop_event.set()
                    break

        threading.Thread(target=watch_stdin_stop, daemon=True).start()

        def notify_started():
            send_message({"event": "break_started"})

        def notify_finished():
            send_message({"event": "break_finished"})

        def notify_cancelled():
            send_message({"event": "break_cancelled"})

        run_bunny_break_overlay(
            duration_seconds=int(msg.get("durationSeconds", 120)),
            count=int(msg.get("count", 0)),
            win_left=int(msg.get("winLeft", 0)),
            win_top=int(msg.get("winTop", 0)),
            win_width=int(msg.get("winWidth", 1280)),
            win_height=int(msg.get("winHeight", 800)),
            stop_event=stop_event,
            on_break_started=notify_started,
            on_break_finished=notify_finished,
            on_break_cancelled=notify_cancelled,
        )
        stop_event.set()
        sys.stdout.buffer.flush()
        os._exit(0)


if __name__ == "__main__":
    main()
