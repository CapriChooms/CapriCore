// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { root } from '../packages/runtime/src/host/paths.mjs';

test(
  'Windows Setup closes the prior desktop, escalating only for the verified installation',
  { skip: process.platform !== 'win32', timeout: 30000 },
  () => {
    using temp = mkdtempDisposableSync(path.join(tmpdir(), 'capri-upgrade-'));
    const script = String.raw`
      $ErrorActionPreference='Stop'
      . (Join-Path $env:INSTALLER_SCRIPTS 'common.ps1')
      . (Join-Path $env:INSTALLER_SCRIPTS 'close-desktop.ps1')
      $target=Join-Path $PWD 'Old installation'
      $run=Join-Path $target 'data/run'
      $marker=Join-Path $run 'desktop.json'
      $stop=Join-Path $run 'desktop.stop'
      $exe=Join-Path $target 'node_modules/electron/dist/Capri.exe'
      $null=[IO.Directory]::CreateDirectory((Split-Path -Parent $exe))
      $null=[IO.Directory]::CreateDirectory($run)
      Stop-CapriPreviousDesktop $target
      Add-Type -TypeDefinition @'
using System.IO;
using System.Threading;
public class Fixture {
    public static int Main(string[] args) {
        for(int i=0;i<1000;i++) {
            if(args.Length>0 && File.Exists(args[0])) return 7;
            Thread.Sleep(10);
        }
        return 9;
    }
}
'@ -OutputAssembly $exe -OutputType ConsoleApplication
      foreach($kind in @('graceful','unresponsive','foreign-executable')){
          $start=@{FilePath=$exe;WindowStyle='Hidden';PassThru=$true}
          if($kind -eq 'graceful'){$start.ArgumentList='"'+$stop+'"'}
          if($kind -eq 'foreign-executable'){
              $other=Join-Path $PWD 'Capri.exe'
              Copy-Item -LiteralPath $exe -Destination $other
              $start.FilePath=$other
          }
          $child=Start-Process @start
          try{
              $entry=@{pid=$child.Id;startedAt='1';projectRoot=$target;executable=$exe}
              Write-CapriJson $marker $entry
              Stop-CapriPreviousDesktop $target 500
              if($child.HasExited -or [IO.File]::Exists($stop)){throw 'Stopped a reused PID.'}
              $entry.startedAt=[string]$child.StartTime.ToUniversalTime().Ticks
              $entry.projectRoot=$PWD.Path
              Write-CapriJson $marker $entry
              Stop-CapriPreviousDesktop $target 500
              if($child.HasExited -or [IO.File]::Exists($stop)){throw 'Crossed installation roots.'}
              $entry.projectRoot=$target
              Write-CapriJson $marker $entry
              if($kind -eq 'foreign-executable'){
                  $rejected=$false
                  try{Stop-CapriPreviousDesktop $target 500}catch{$rejected=$true}
                  if(-not $rejected -or $child.HasExited -or [IO.File]::Exists($stop)){
                      throw 'The real process image was not checked.'
                  }
              }else{
                  Stop-CapriPreviousDesktop $target 1200
                  if(-not $child.WaitForExit(1000)){throw 'The previous instance was not stopped.'}
                  if($kind -eq 'graceful' -and $child.ExitCode -ne 7){throw 'Did not attempt graceful exit.'}
                  if($kind -eq 'unresponsive' -and $child.ExitCode -in @(7,9)){throw 'Did not force exit.'}
              }
          }finally{
              if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}
              $child.Dispose()
              [IO.File]::Delete($stop)
          }
      }
    `;
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        cwd: temp.path,
        env: { ...process.env, INSTALLER_SCRIPTS: path.join(root, 'packages/installer/windows') },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 24000,
      },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
    assert.equal(result.stderr, '');
  },
);

test(
  'Setup waits for the matching window even after handoff, but detects crashes and bounds the wait',
  { skip: process.platform !== 'win32' },
  () => {
    using temp = mkdtempDisposableSync(path.join(tmpdir(), 'capri-launch-'));
    const script = String.raw`
      $ErrorActionPreference='Stop'
      Add-Type -AssemblyName System.Windows.Forms
      . (Join-Path $env:INSTALLER_SCRIPTS 'common.ps1')
      . (Join-Path $env:INSTALLER_SCRIPTS 'install-discovery.ps1')
      $file=Join-Path $PWD 'receipt.json'
      $token=[Guid]::NewGuid().ToString('N')
      $live=@{HasExited=$false}
      $handoff=@{HasExited=$true;ExitCode=0}
      $crash=@{HasExited=$true;ExitCode=17}
      function Publish([string]$key,[string]$state,[int]$id){
          Write-CapriJson $file @{schemaVersion=1;nonce=$key;phase=$state;pid=$id}
      }
      Publish 'other-launch' 'window-ready' 42
      $script:ticks=@()
      $result=Wait-CapriInstalledWindow $handoff $file $token 5 {
          param($sec)
          $script:ticks+=$sec
          Publish $token 'window-ready' 42
      }
      if($script:ticks.Count -ne 1 -or $script:ticks[0] -ne 0 -or $result.pid -ne 42 -or (Test-Path $file)){
          throw 'Accepted a stale receipt or lost an existing window'
      }
      Publish $token 'starting' 42
      try{
          Wait-CapriInstalledWindow $crash $file $token 5
          throw 'Accepted an incomplete startup'
      }catch{if($_.Exception.Message -ne 'CapriCore launcher exited 17'){throw}}
      Publish $token 'window-ready' 0
      try{
          Wait-CapriInstalledWindow $live $file $token 1
          throw 'Accepted a receipt without a running PID'
      }catch [TimeoutException]{
          if(-not (Test-Path $file) -or $_.Exception.Message -notmatch 'window-ready'){throw}
      }
      $script:ticks=@()
      $result=Wait-CapriInstalledWindow $live $file $token 5 {
          param($sec)
          $script:ticks+=$sec
          if($sec -ge 1){Publish $token 'window-ready' 43}
      }
      if($result.elapsedMs -lt 1000 -or $result.pid -ne 43 -or $script:ticks.Count -ne 2){
          throw 'Expected one update per second and an acknowledged window'
      }
    `;
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        cwd: temp.path,
        env: { ...process.env, INSTALLER_SCRIPTS: path.join(root, 'packages/installer/windows') },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000,
      },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
  },
);
