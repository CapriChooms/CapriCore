// SPDX-License-Identifier: GPL-3.0-only
// Opt in on a Windows desktop. Creates two temporary WinForms windows and
// sends input only to the fixture's own controls. No microphone or model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { mkdtempDisposableSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import {
  WindowsObservation,
  WindowsReader,
  WindowsInput,
} from '../apps/desktop/realtime/windows-reader.mjs';
import {
  callApplicationBridge,
  applicationBridgeExecutable,
} from '../integrations/desktop-actions/service.mjs';
import { RealtimeComputer } from '../apps/desktop/realtime/session.mjs';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';

const fixture = String.raw`
using System;
using System.Windows.Forms;
using System.Threading;
using System.Diagnostics;
using System.Runtime.InteropServices;
class Probe {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint caller,uint other,bool attach);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    static void ActivateFixture(Form a){
        uint pid;
        var caller=GetWindowThreadProcessId(a.Handle,out pid);
        var other=GetWindowThreadProcessId(GetForegroundWindow(),out pid);
        bool attached=other!=0&&caller!=other&&AttachThreadInput(caller,other,true);
        try{SetForegroundWindow(a.Handle);a.Activate();}
        finally{if(attached)AttachThreadInput(caller,other,false);}
    }
    [STAThread] static void Main(){
        // A foreground form can still be covered by an always-on-top app.
        // Keep both probe windows in the same band during pointer and focus tests.
        var a=new Form{TopMost=true,Text="Observation A",Width=600,Height=440};
        var b=new Form{TopMost=true,Text="Observation B"};
        var field=new TextBox{Name="City",AccessibleName="City",Left=15,Top=15,Width=150,TabStop=false};
        var button=new Button{Name="Save",Text="Save",Left=15,Top=60};
        var combo=new ComboBox{AccessibleName="Destination",Left=20,Top=170,Width=200,DropDownStyle=ComboBoxStyle.DropDown,TabStop=false};
        int count=0;
        field.TextChanged+=(s,e)=>{
            if((count==0&&field.Text=="Oslo")||(count==1&&field.Text=="\u041a\u0430\u0437\u0430\u043d\u044c"))count++;
        };
        a.Controls.AddRange(new Control[]{field,button});
        var details=new GroupBox{Text="Details",Left=10,Top=100,Width=540,Height=240};
        details.Controls.Add(combo);
        for(int i=0;i<16;i++)details.Controls.Add(new Label{Text="Label "+i,Left=10+(i%4)*110,Top=30+(i/4)*28});
        a.Controls.Add(details);
        var list=new ListBox{Left=180,Top=10,Width=200,Height=80,TabStop=false};
        for(int i=0;i<30;i++)list.Items.Add("Row "+i);
        a.Controls.Add(list);
        var pathButtons=new Button[3];
        string clicks="",gesture="";
        bool hideNext=false;
        for(int i=0;i<3;i++){
            int index=i;
            var item=pathButtons[i]=new Button{Left=12+i*100,Top=350,Width=80,Height=30,Text="Point"+i};
            item.Click+=(s,e)=>{clicks+=index;if(hideNext&&index==0)pathButtons[1].Visible=false;};
            a.Controls.Add(item);
        }
        var pad=new Panel{Left=390,Top=10,Width=170,Height=86};
        pad.MouseDown+=(s,e)=>{gesture=e.Button.ToString();pad.Capture=true;};
        pad.MouseMove+=(s,e)=>{
            if(e.Button!=MouseButtons.None&&e.Y<30&&e.X>55&&e.X<115&&!gesture.Contains("via"))gesture+="via";
        };
        pad.MouseUp+=(s,e)=>{gesture+="up";pad.Capture=false;};
        a.Controls.Add(pad);
        a.Shown+=(s,e)=>{
            a.Activate();
            Console.WriteLine(a.Handle.ToInt64()+" "+Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks);
            new Thread(()=>{
                string cmd;
                while((cmd=Console.ReadLine())!=null){
                    a.Invoke(new Action(()=>{
                        if(cmd=="filter"){
                            Console.WriteLine(field.Text);
                            field.Clear();
                            return;
                        }
                        if(cmd=="comboPoint"){
                            var point=combo.PointToScreen(new System.Drawing.Point(20,10));
                            Console.WriteLine(point.X+" "+point.Y);
                            return;
                        }
                        if(cmd=="comboValue"){Console.WriteLine(combo.Text);return;}
                        if(cmd=="points"){
                            var origin=pad.PointToScreen(new System.Drawing.Point(0,0));
                            Console.WriteLine(origin.X+" "+origin.Y);
                            return;
                        }
                        if(cmd=="path"){Console.WriteLine(clicks+"-"+gesture+"-"+Control.MouseButtons);return;}
                        if(cmd=="hideNext"){hideNext=true;clicks="";Console.WriteLine("ready");return;}
                        if(cmd=="restore"){pathButtons[1].Visible=true;hideNext=false;Console.WriteLine("ready");return;}
                        if(cmd=="list"){
                            var point=list.PointToScreen(new System.Drawing.Point(40,40));
                            Console.WriteLine(point.X+" "+point.Y+" "+list.TopIndex);
                            return;
                        }
                        if(cmd=="maximize"){
                            a.WindowState=FormWindowState.Maximized;
                            ActivateFixture(a);
                            list.TopIndex=15;
                            Cursor.Position=list.PointToScreen(new System.Drawing.Point(40,40));
                            Console.WriteLine(a.WindowState);
                            return;
                        }
                        if(cmd=="away"){b.Show();b.Activate();}
                        if(cmd=="first")ActivateFixture(a);
                        if(cmd=="back"){b.Hide();a.Activate();field.Focus();}
                        if(cmd=="rename")button.Text="Changed";
                        if(cmd=="duplicate")a.Controls.Add(new Button{Name="Save",Text="Other",Left=110,Top=60});
                        var current=Control.FromHandle(GetForegroundWindow());
                        var active=current==null?null:current.FindForm();
                        Console.WriteLine((active==a?"A":active==b?"B":"other")+" "+count);
                    }));
                }
                a.BeginInvoke(new Action(()=>a.Close()));
            }){IsBackground=true}.Start();
        };
        Application.Run(a);
    }
}`;

test(
  'Windows live observation, narrow checks, foreground switch and recovery',
  {
    skip: process.platform !== 'win32' || process.env.CAPRI_TEST_INTERACTIVE_UIA !== '1',
    timeout: 60000,
  },
  async (t) => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-ad1-'));
    const root = dir.path;
    const source = 'integrations/desktop-actions/native/DesktopActions.cs';
    mkdirSync(path.dirname(path.join(root, source)), { recursive: true });
    copyFileSync(source, path.join(root, source));
    applicationBridgeExecutable(root);
    writeFileSync(path.join(root, 'Probe.cs'), fixture);
    const exe = path.join(root, 'Probe.exe');
    execFileSync(
      path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
      [
        '/nologo',
        '/target:winexe',
        '/r:System.Windows.Forms.dll',
        '/r:System.Drawing.dll',
        '/out:' + exe,
        path.join(root, 'Probe.cs'),
      ],
      { windowsHide: true },
    );
    const child = spawn(exe);
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const ask = async (cmd) => {
      child.stdin.write(cmd + '\n');
      return (await lines.next()).value.trim();
    };
    const cancel = new AbortController();
    const signal = cancel.signal;
    const options = { root, signal, valid: () => !signal.aborted };
    const observation = new WindowsObservation(options);
    const workers = new Set();
    const track = (pipe) => {
      workers.add(pipe);
      return pipe;
    };
    let rt;
    try {
      const [windowId, startedAtTicks] = (await lines.next()).value.split(' ');
      const binding = { windowId, startedAtTicks, processId: String(child.pid) };
      await wait(350);
      assert.equal(await ask('first'), 'A 0');
      const request = { action: 'computer_state', liveObservation: 'controls', scope: 'active' };
      const read = () => observation.readState(request, { signal });
      await observation.pin(signal);
      const stats = {};
      async function time(name, work) {
        const ms = [];
        for (let i = 0; i < 3; i++) {
          const start = performance.now();
          const data = await work().catch(async (error) => {
            t.diagnostic(name + ' iteration ' + i + ' ' + (await ask('status')));
            throw error;
          });
          ms.push(Math.round(performance.now() - start));
          assert.equal(data.windowId, windowId);
          if (name.endsWith('State')) {
            assert.equal(data.liveChecked, true);
            const form = data.untrustedControls.filter((row) => !row.surface);
            if (name === 'windowState') {
              assert.deepEqual(data.desktopSurfaces, []);
              assert.equal(form.length, data.untrustedControls.length);
            }
            assert.ok(form.every((row) => row.pageContent === false));
            const matches = (label) => form.filter((row) => row.untrustedName === label);
            assert.equal(matches('Save').length, 1);
            assert.equal(matches('Save')[0].clickKind, 'control');
            assert.equal(matches('City').length, 1);
            assert.equal(matches('City')[0].editable, true);
            for (let n = 0; n < 16; n++) assert.equal(matches('Label ' + n).length, 1);
          }
        }
        stats[name] = ms.sort((a, b) => a - b)[1];
        t.diagnostic('Median ms (3 samples) ' + name + ' ' + stats[name]);
      }
      const listState = async () => (await ask('list')).split(' ').map(Number);
      const [x, y, top] = await listState();
      assert.equal(top, 0);
      const wheel = { ...binding, action: 'computer_scroll', x, y, amount: -2, durationMs: 0 };
      const {
        x: left,
        y: upper,
        width,
        height,
      } = await callApplicationBridge(root, request, { signal });
      const observedWindowBounds = { x: left, y: upper, width, height };
      await assert.rejects(
        callApplicationBridge(
          root,
          {
            ...wheel,
            observedWindowBounds: { ...observedWindowBounds, width: width + 10 },
          },
          { signal },
        ),
      );
      assert.equal((await listState())[2], 0);
      await callApplicationBridge(root, { ...wheel, observedWindowBounds }, { signal });
      await wait(180);
      assert.ok((await listState())[2] > 0, 'wheel input reached the intended list');
      const controls = (await callApplicationBridge(root, request, { signal })).untrustedControls;
      const ordered = [0, 1, 2].map((n) => {
        const {
          id: controlId,
          x,
          y,
          untrustedName: label,
        } = controls.find((c) => c.untrustedName === 'Point' + n);
        return { x, y, label, controlId };
      });
      const dispatchPath = (action, pointerPath, button = 'left') =>
        callApplicationBridge(
          root,
          {
            ...binding,
            action,
            observedWindowBounds,
            pointerPath,
            button,
            clickCount: 1,
            durationMs: 180,
          },
          { signal },
        );
      const all = await dispatchPath('computer_click', ordered);
      assert.equal(all.completedClicks, 3);
      assert.equal(await ask('path'), '012--None');
      await ask('hideNext');
      const partial = await dispatchPath('computer_click', ordered);
      assert.equal(partial.pathInterrupted, true);
      assert.equal(partial.completedClicks, 1);
      assert.equal(await ask('path'), '0--None');
      await ask('restore');
      const filter = controls.find((c) => c.untrustedName === 'City');
      const focusAndType = {
        ...binding,
        action: 'computer_type',
        mode: 'replace',
        text: 'Portal 2',
        locateFilter: true,
        x: filter.x,
        y: filter.y,
        observedWindowBounds,
        durationMs: 100,
      };
      await callApplicationBridge(root, focusAndType, { signal });
      await assert.rejects(
        callApplicationBridge(root, { ...focusAndType, text: 'Other title' }, { signal }),
      );
      assert.equal(await ask('filter'), 'Portal 2');
      const dictation = {
        ...focusAndType,
        dictationField: true,
        text: 'North',
        expectedValueSha256: createHash('sha256').update('').digest('hex'),
      };
      const speak = (command) => callApplicationBridge(root, command, { signal });
      const { locateFilter, ...nativeEdit } = dictation;
      await assert.rejects(speak({ ...nativeEdit, controlId: 'stale' }), {
        code: 'COMPUTER_FIELD_STALE',
        inputPerformed: false,
      });
      await assert.rejects(
        speak({ ...dictation, observedWindowBounds: { ...observedWindowBounds, x: left + 1 } }),
        { code: 'COMPUTER_OBSERVATION_CHANGED', inputPerformed: false },
      );
      assert.equal(await ask('filter'), '');
      assert.equal((await speak({ ...nativeEdit, controlId: filter.id })).typed, true);
      await assert.rejects(speak(dictation), {
        code: 'COMPUTER_FIELD_NOT_EMPTY',
        inputPerformed: false,
      });
      assert.equal(await ask('filter'), 'North');
      const [cx, cy] = (await ask('comboPoint')).split(' ').map(Number);
      assert.equal((await speak({ ...dictation, x: cx, y: cy, text: 'River' })).typed, true);
      assert.equal(await ask('comboValue'), 'River');
      t.diagnostic(
        'Native and pictured edits matched the expected field, empty draft and window bounds',
      );
      const [px, py] = (await ask('points')).split(' ').map(Number);
      const pathPoints = [
        [15, 68],
        [85, 14],
        [145, 68],
      ].map(([x, y]) => ({ x: px + x, y: py + y }));
      await dispatchPath('computer_pointer', pathPoints);
      assert.equal(await ask('path'), '0--None');
      for (const button of ['left', 'right']) {
        await dispatchPath('computer_drag', pathPoints, button);
        await wait(70);
        assert.equal(
          await ask('path'),
          '0-' + (button === 'left' ? 'Left' : 'Right') + 'viaup-None',
        );
      }
      t.diagnostic(
        'Native click chain, disappearing target, pointer path and both drag buttons passed',
      );
      await time('coldState', () => callApplicationBridge(root, request, { signal }));
      await read();
      await time('residentState', read);
      await time('windowState', () =>
        observation.readState({ ...request, windowOnly: true }, { signal }),
      );
      const reader = track(new WindowsReader({ ...options, binding, foregroundOnly: true }));
      const view = await reader.read();
      const button = view.controls.find((c) => c.label === 'Save');
      const edit = view.controls.find((c) => c.label === 'City');
      assert.ok(button?.probe && edit?.probe, 'Both fixture controls should support direct probes');
      await time('full', () => reader.read());
      await time('target', async () => {
        const data = await reader.target(edit);
        assert.equal(data.targeted, true);
        assert.equal(data.controls.length, 1);
        assert.equal(data.controls[0].id, edit.id);
        return data;
      });
      const check = await observation.pin(signal);
      await check();
      assert.equal(await ask('away'), 'B 0');
      await wait(50);
      assert.equal(await ask('back'), 'A 0');
      await wait(50);
      await assert.rejects(check, { code: 'COMPUTER_FOREGROUND_CHANGED' });
      await (
        await observation.pin(signal)
      )();
      let mic,
        failDiscovery = false,
        wheelWrites = 0,
        probes = 0,
        readers = 0;
      const control = new ComputerControl({
        allowed: () => true,
        canStart: () => false,
        registerEscape: () => true,
        unregisterEscape() {},
        showBorder() {},
        hideBorder() {},
        bridge: async (cmd, opts) => {
          if (failDiscovery && cmd.action === 'computer_scroll') {
            assert.equal(cmd.windowId, windowId);
            assert.equal(cmd.wheelOnly, true);
            wheelWrites++;
            return callApplicationBridge(root, cmd, opts);
          }
          assert.equal(cmd.action, 'computer_realtime_view');
          if (failDiscovery && !cmd.windowId)
            throw Object.assign(Error(), { code: 'COMPUTER_TARGET_STALE' });
          const result = await callApplicationBridge(root, cmd, opts);
          assert.equal(result.windowId, windowId);
          assert.equal(result.processId, binding.processId);
          return result;
        },
      });
      rt = new RealtimeComputer({
        control,
        allowed: () => true,
        fullAccess: () => true,
        bindDesktopVoice: async (opts) => {
          mic = opts;
          return () => {};
        },
        observation: () => observation,
        reader: (opts) => {
          readers++;
          const pipe = track(new WindowsReader({ root, ...opts }));
          const target = pipe.target.bind(pipe);
          pipe.target = async (field) => {
            const data = await target(field);
            if (data.targeted) probes++;
            return data;
          };
          return pipe;
        },
        input: (opts) => {
          assert.equal(opts.binding.windowId, windowId);
          assert.equal(opts.binding.processId, binding.processId);
          assert.equal(opts.binding.startedAtTicks, startedAtTicks);
          return track(new WindowsInput({ root, ...opts }));
        },
      });
      await rt.invoke({ op: 'desktop' });
      for (const [i, text] of ['Type «Oslo» into City', 'Введи «Казань» в поле City'].entries()) {
        mic.onSpeech();
        const status = await mic.onText(text);
        await wait(80);
        assert.equal(await ask('status'), 'A ' + (i + 1), JSON.stringify(status));
        assert.equal(status.result?.verified, true, JSON.stringify(status));
      }
      assert.equal(readers, 1);
      assert.equal(probes, 3);
      await ask('rename');
      assert.equal((await reader.target(button)).controls[0].label, 'Changed');
      await ask('duplicate');
      await assert.rejects(reader.target(button));
      await rt.stop();
      failDiscovery = true;
      assert.equal(await ask('maximize'), 'Maximized');
      await wait(180);
      await rt.invoke({ op: 'desktop' });
      const before = (await listState())[2];
      assert.ok(before > 0);
      const outcome = await mic.onText('Scroll up');
      await wait(150);
      assert.equal(wheelWrites, 1, JSON.stringify(outcome));
      assert.ok((await listState())[2] < before, 'one wheel input moved the maximized list');
      assert.equal(outcome.result?.verified, true, JSON.stringify(outcome));
    } finally {
      await rt?.stop();
      for (const pipe of [observation.monitor, observation.state]) if (pipe) track(pipe);
      cancel.abort();
      for (const pipe of workers) pipe.close();
      if (child.exitCode === null) {
        const ended = once(child, 'close');
        child.stdin.end();
        await ended;
      }
      await Promise.all([...workers].map((pipe) => pipe.exited));
    }
  },
);
