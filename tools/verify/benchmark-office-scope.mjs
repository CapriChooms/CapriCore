// SPDX-License-Identifier: GPL-3.0-only
// Read-only OOXML evidence for synthetic computer-control benchmark files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { resourceRoot as root } from '../../packages/runtime/src/host/paths.mjs';

const parent = path.join(root, '.runtime/computer-control-benchmark');
const catalog = path.join(root, 'tools/verify/computer-control-scenarios.json');
const apps = {
  'Microsoft Word': { extension: 'docx', executable: 'WINWORD.EXE' },
  'Microsoft Excel': { extension: 'xlsx', executable: 'EXCEL.EXE' },
  'Microsoft PowerPoint': { extension: 'pptx', executable: 'POWERPNT.EXE' },
};
const readPackage = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$request = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CAPRI_BENCHMARK_OFFICE_REQUEST)))
if ($request.pid) {
    $selected = [Diagnostics.Process]::GetProcessById([int]$request.pid)
    try {
        $actual = [IO.Path]::GetFullPath($selected.MainModule.FileName)
        $matched = $false
        foreach ($view in @('Registry64','Registry32')) {
            $registry = [Microsoft.Win32.RegistryKey]::OpenBaseKey('LocalMachine',$view)
            try {
                $key = $registry.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\' + $request.executable)
                if ($key) {
                    try {
                        $registered = $key.GetValue('')
                        if ($registered -and $actual -ieq [IO.Path]::GetFullPath($registered)) { $matched = $true }
                    } finally { $key.Dispose() }
                }
            } finally { $registry.Dispose() }
        }
        if (!$matched -or [IO.Path]::GetFileName($actual) -ine $request.executable -or
            [string]$selected.StartTime.ToUniversalTime().Ticks -cne $request.startedAt -or
            ($request.window -and !$request.dialog -and [string]$selected.MainWindowHandle.ToInt64() -cne $request.window)) {
            throw 'Selected Office process identity no longer matches.'
        }
        if ($request.dialog) {
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CapriOfficeOwner {
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    public static bool Matches(long dialog, long owner, uint requested) {
        var child = new IntPtr(dialog);
        var parent = new IntPtr(owner);
        uint childPid, parentPid;
        if (GetWindowThreadProcessId(child, out childPid) == 0 ||
            GetWindowThreadProcessId(parent, out parentPid) == 0 ||
            childPid != requested || parentPid != requested || child == parent) return false;
        return GetWindow(child, 4) == parent;
    }
}
'@
            if (![CapriOfficeOwner]::Matches([long]$request.dialog,[long]$request.window,[uint32]$request.pid)) {
                throw 'Selected Office dialog owner no longer matches.'
            }
        }
    } finally { $selected.Dispose() }
}
if ($request.attestOnly) {
    @{ executable = $actual; processAttested = $true } | ConvertTo-Json -Compress
    exit 0
}
Add-Type -AssemblyName System.IO.Compression
$inputStream = [IO.File]::Open($request.file,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
try {
    if ($inputStream.Length -gt 16777216) { throw 'Office fixture exceeds package budget.' }
    $zip = [IO.Compression.ZipArchive]::new($inputStream,[IO.Compression.ZipArchiveMode]::Read,$true)
    try {
        $entries = [Collections.Generic.Dictionary[string,IO.Compression.ZipArchiveEntry]]::new([StringComparer]::Ordinal)
        $total = 0L
        foreach ($entry in $zip.Entries) {
            $total += $entry.Length
            if ($entries.Count -ge 400 -or $entry.Length -gt 4194304 -or $total -gt 33554432 -or
                $entry.FullName -match '(^/|\\|(?:^|/)\.\.(?:/|$)|vbaProject|macrosheets)' -or
                $entries.ContainsKey($entry.FullName)) { throw 'Invalid or oversized Office fixture package.' }
            $entries.Add($entry.FullName,$entry)
        }
        function Part([string]$name,[switch]$Optional) {
            if (!$entries.ContainsKey($name)) {
                if ($Optional) { return $null }
                throw 'Expected an Office document part.'
            }
            $readerSettings = [Xml.XmlReaderSettings]::new()
            $readerSettings.DtdProcessing = 'Prohibit'
            $readerSettings.XmlResolver = $null
            $readerSettings.MaxCharactersInDocument = 4194304
            $stream = $entries[$name].Open()
            try {
                $reader = [Xml.XmlReader]::Create($stream,$readerSettings)
                try {
                    $part = [Xml.XmlDocument]::new()
                    $part.XmlResolver = $null
                    $part.Load($reader)
                    return $part
                } finally { $reader.Dispose() }
            } finally { $stream.Dispose() }
        }
        function NodeText($node,[string]$query) {
            $item = $node.SelectSingleNode($query)
            if ($item -is [Xml.XmlAttribute]) { return $item.get_Value() }
            if ($item) { return $item.InnerText }
            return ''
        }
        function TextRuns($node,[switch]$Lines) {
            $query = ".//*[local-name()='t']"
            if ($Lines) { $query += " | .//*[local-name()='br' or local-name()='cr' or local-name()='tab']" }
            return (($node.SelectNodes($query) | ForEach-Object {
                if ($_.LocalName -eq 't') { $_.InnerText }
                elseif ($_.LocalName -eq 'tab') { [string][char]9 }
                else { [string][char]10 }
            }) -join '')
        }
        function Relationship($rels,$id,[string]$prefix,[string]$pattern) {
            foreach ($row in $rels.DocumentElement.SelectNodes("./*[local-name()='Relationship']")) {
                if ($row.GetAttribute('Id') -ne $id) { continue }
                $target = $row.GetAttribute('Target')
                if ($row.GetAttribute('TargetMode') -ieq 'External') { break }
                if ($target.StartsWith('/')) { $target = $target.Substring(1) } else { $target = $prefix + $target }
                if ($target -cmatch $pattern) { return $target }
            }
            throw 'The benchmark does not follow unrecognized or remote Office relationships.'
        }
        $mainPart, $mainType = switch ($request.extension) {
            'docx' { 'word/document.xml'; 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml' }
            'xlsx' { 'xl/workbook.xml'; 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' }
            'pptx' { 'ppt/presentation.xml'; 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml' }
            default { throw 'Unsupported Office fixture.' }
        }
        $types = Part '[Content_Types].xml'
        $rootRels = Part '_rels/.rels'
        $declared = $types.DocumentElement.SelectSingleNode("./*[local-name()='Override' and @PartName='/$mainPart']")
        $officeLink = $rootRels.DocumentElement.SelectSingleNode("./*[local-name()='Relationship' and
            (@Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument' or
             @Type='http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument')]")
        if (!$declared -or $declared.GetAttribute('ContentType') -cne $mainType -or
            !$officeLink -or $officeLink.GetAttribute('TargetMode') -ieq 'External' -or
            $officeLink.GetAttribute('Target').TrimStart('/') -cne $mainPart) {
            throw 'The expected Office main part is not declared.'
        }
        function BulletParagraph($paragraph,$numbering) {
            if (!$numbering) { return $false }
            $numId = NodeText $paragraph "./*[local-name()='pPr']/*[local-name()='numPr']/*[local-name()='numId']/@*[local-name()='val']"
            $level = NodeText $paragraph "./*[local-name()='pPr']/*[local-name()='numPr']/*[local-name()='ilvl']/@*[local-name()='val']"
            if (!$level) { $level = '0' }
            if ($numId -notmatch '^[1-9]\d{0,7}$' -or $level -notmatch '^\d{1,2}$') { return $false }
            $num = $numbering.SelectSingleNode("//*[local-name()='num' and @*[local-name()='numId']='$numId']")
            if (!$num) { return $false }
            $override = NodeText $num "./*[local-name()='lvlOverride' and @*[local-name()='ilvl']='$level']/*[local-name()='lvl']/*[local-name()='numFmt']/@*[local-name()='val']"
            if ($override) { return $override -ceq 'bullet' }
            $abstractId = NodeText $num "./*[local-name()='abstractNumId']/@*[local-name()='val']"
            if ($abstractId -notmatch '^\d{1,8}$') { return $false }
            $format = NodeText $numbering "//*[local-name()='abstractNum' and @*[local-name()='abstractNumId']='$abstractId']/*[local-name()='lvl' and @*[local-name()='ilvl']='$level']/*[local-name()='numFmt']/@*[local-name()='val']"
            return $format -ceq 'bullet'
        }
        $metadata = @{}
        switch ($request.extension) {
            'docx' {
                $doc = Part 'word/document.xml'
                $numbering = Part 'word/numbering.xml' -Optional
                $body = $doc.SelectSingleNode("/*[local-name()='document']/*[local-name()='body']")
                if (!$body) { throw 'Invalid Word body.' }
                $metadata.paragraphs = @($body.SelectNodes("./*[local-name()='p']") | ForEach-Object {
                    $text = TextRuns $_ -Lines
                    if ($text.Length) { @{ text = $text; bullet = (BulletParagraph $_ $numbering) } }
                })
                $metadata.tables = @($body.SelectNodes("./*[local-name()='tbl']") | ForEach-Object {
                    @{
                        merged = [bool]$_.SelectSingleNode(".//*[local-name()='gridSpan' or local-name()='vMerge']")
                        rows = @($_.SelectNodes("./*[local-name()='tr']") | ForEach-Object {
                            @{ cells = @($_.SelectNodes("./*[local-name()='tc']") | ForEach-Object { TextRuns $_ }) }
                        })
                    }
                })
            }
            'xlsx' {
                $workbook = Part 'xl/workbook.xml'
                $rels = Part 'xl/_rels/workbook.xml.rels'
                $sheetId = NodeText $workbook "//*[local-name()='sheets']/*[local-name()='sheet'][1]/@*[local-name()='id']"
                $sheet = Part (Relationship $rels $sheetId 'xl/' '^xl/worksheets/sheet[0-9]+\.xml$')
                $strings = Part 'xl/sharedStrings.xml' -Optional
                $styles = Part 'xl/styles.xml' -Optional
                $shared = @()
                if ($strings) { $shared = @($strings.DocumentElement.SelectNodes("./*[local-name()='si']") | ForEach-Object { TextRuns $_ }) }
                $formats = @()
                $custom = @{}
                if ($styles) {
                    $formats = @($styles.SelectNodes("//*[local-name()='cellXfs']/*[local-name()='xf']") | ForEach-Object { $_.GetAttribute('numFmtId') })
                    foreach ($format in $styles.SelectNodes("//*[local-name()='numFmts']/*[local-name()='numFmt']")) {
                        $custom[$format.GetAttribute('numFmtId')] = $format.GetAttribute('formatCode')
                    }
                }
                $metadata.cells = @{}
                foreach ($cell in $sheet.SelectNodes("//*[local-name()='sheetData']/*[local-name()='row']/*[local-name()='c']")) {
                    $address = $cell.GetAttribute('r')
                    if ($address -notmatch '^[A-Z]{1,3}[1-9]\d{0,6}$' -or $metadata.cells.Count -ge 256 -or $metadata.cells.ContainsKey($address)) { throw 'Unexpected benchmark cell inventory.' }
                    $type = $cell.GetAttribute('t')
                    $value = NodeText $cell "./*[local-name()='v']"
                    $formula = NodeText $cell "./*[local-name()='f']"
                    if ($type -eq 's') {
                        if ($value -notmatch '^\d{1,8}$' -or [int]$value -ge $shared.Count) { throw 'Invalid shared string index.' }
                        $value = $shared[[int]$value]
                    } elseif ($type -eq 'inlineStr') {
                        $value = TextRuns $cell
                    }
                    $style = $cell.GetAttribute('s')
                    $numberFormat = ''
                    if ($style -match '^\d{1,8}$' -and [int]$style -lt $formats.Count) {
                        $formatId = $formats[[int]$style]
                        if ($formatId -eq '9') { $numberFormat = '0%' }
                        elseif ($formatId -eq '10') { $numberFormat = '0.00%' }
                        elseif ($custom.ContainsKey($formatId)) { $numberFormat = $custom[$formatId] }
                    }
                    $metadata.cells[$address] = @{ value = $value; formula = $formula; numeric = (!$type -or $type -eq 'n'); numberFormat = $numberFormat }
                }
            }
            'pptx' {
                $presentation = Part 'ppt/presentation.xml'
                $rels = Part 'ppt/_rels/presentation.xml.rels'
                $metadata.slides = @($presentation.SelectNodes("//*[local-name()='sldIdLst']/*[local-name()='sldId']") | ForEach-Object {
                    $id = NodeText $_ "./@*[local-name()='id' and namespace-uri() != '']"
                    $slide = Part (Relationship $rels $id 'ppt/' '^ppt/slides/slide[0-9]+\.xml$')
                    @{ texts = @($slide.SelectNodes("//*[local-name()='spTree']/*[local-name()='sp']/*[local-name()='txBody']/*[local-name()='p']") | ForEach-Object {
                        $text = TextRuns $_
                        if ($text.Length) { $text }
                    }) }
                })
            }
            default { throw 'Unsupported Office fixture.' }
        }
        ConvertTo-Json -InputObject $metadata -Depth 14 -Compress
    } finally { $zip.Dispose() }
} finally { $inputStream.Dispose() }
`;

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const noEntry = (file) => lstatSync(file, { throwIfNoEntry: false });
function direct(file, directory = false) {
  const info = lstatSync(file);
  assert(
    !info.isSymbolicLink() && (directory ? info.isDirectory() : info.isFile() && info.nlink === 1),
  );
  assert.equal(realpathSync(file).toLowerCase(), file.toLowerCase(), 'Use a direct scratch path.');
  return info;
}

function percentage(cell) {
  const format = /^0(?:\.(0{1,4}))?%$/u.exec(cell?.numberFormat ?? '');
  if (!cell?.numeric || !format || !/^-?\d+(?:\.\d+)?$/u.test(cell.value)) return undefined;
  return (Number(cell.value) * 100).toFixed(format[1]?.length ?? 0) + '%';
}

function packageEvidence(field, data) {
  if (field === 'document') return data.paragraphs?.flatMap(({ text }) => text.split('\n'));
  if (field === 'list-marker')
    return data.paragraphs?.length >= 2 &&
      data.paragraphs[0].bullet === false &&
      data.paragraphs.slice(1).every(({ bullet }) => bullet)
      ? 'bulleted'
      : undefined;
  if (field === 'table')
    return data.tables?.length === 1 && !data.tables[0].merged
      ? data.tables[0].rows.map(({ cells }) => cells)
      : undefined;
  if (field === 'slide-count') return String(data.slides?.length);
  const slide = /^slide (\d+) text$/u.exec(field);
  if (slide) return data.slides?.[Number(slide[1]) - 1]?.texts;
  const excel = /^([A-Z]+[0-9]+)(?: (formula|display|numeric value))?$/u.exec(field);
  if (!excel) return undefined;
  const cell = data.cells?.[excel[1]];
  if (excel[2] === 'display') return percentage(cell);
  if (excel[2] === 'formula') return cell?.formula ? '=' + cell.formula : undefined;
  if (excel[2] === 'numeric value') return cell?.numeric ? cell.value : undefined;
  return cell?.value;
}

export function loadOfficeFixture(values) {
  assert(process.platform === 'win32', 'The Office package verifier uses in-box Windows .NET.');
  assert(/^D(?:39|4[0-4])$|^H1[7-9]$/u.test(values.case ?? ''), 'Choose one Office case.');
  assert(values.scratch, 'Supply a scratch folder from benchmark-computer-control.mjs --prepare.');
  const scratch = path.resolve(values.scratch);
  const folder = path.dirname(scratch);
  assert.equal(path.dirname(folder), parent);
  assert.equal(path.basename(scratch), 'workspace');
  assert(new RegExp('^' + values.case + '-[A-Za-z0-9]{6}$', 'u').test(path.basename(folder)));
  [path.dirname(parent), parent, folder, scratch].forEach((directory) => direct(directory, true));
  const receipt = path.join(folder, 'case.json');
  assert(direct(receipt).size < 64 * 1024);
  const scenario = JSON.parse(readFileSync(catalog, 'utf8')).find(({ id }) => id === values.case);
  assert.deepEqual(JSON.parse(readFileSync(receipt, 'utf8')), scenario);
  assert.equal(scenario.apps.length, 1);
  const [app] = scenario.apps;
  const spec = apps[app];
  assert(spec);
  const [output] = scenario.success.filter(({ type }) => type === 'file-exists');
  assert(output?.expected === true);
  assert(new RegExp('^[a-z0-9][a-z0-9-]{0,80}\\.' + spec.extension + '$', 'u').test(output.target));
  const file = path.join(scratch, output.target);
  return { scenario, app, spec, scratch, folder, file, output };
}

function readOffice(values, fixture, { attestOnly = false, dialog } = {}) {
  assert(Boolean(values.pid) === Boolean(values['started-at']) && (!values.window || values.pid));
  for (const identity of [values.pid, values['started-at'], values.window, dialog].filter(Boolean))
    assert(/^[1-9]\d{0,19}$/u.test(identity), 'Use a positive process or window identity.');
  const powerShell = path.win32.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  );
  const input = {
    ...fixture.spec,
    file: fixture.file,
    pid: values.pid,
    startedAt: values['started-at'],
    window: values.window,
    attestOnly,
    dialog,
  };
  const parsed = spawnSync(
    powerShell,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '& ([ScriptBlock]::Create([Console]::In.ReadToEnd()))',
    ],
    {
      encoding: 'utf8',
      input: readPackage,
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        CAPRI_BENCHMARK_OFFICE_REQUEST: Buffer.from(JSON.stringify(input)).toString('base64'),
      },
    },
  );
  return parsed.error || parsed.status !== 0 ? null : JSON.parse(parsed.stdout);
}

export function attestOfficeProcess(values, fixture, dialog) {
  assert(values.pid && values['started-at'] && values.window);
  return readOffice(values, fixture, { attestOnly: true, dialog });
}

export function verifyOfficePackage(values, fixture = loadOfficeFixture(values)) {
  const { scenario, app, file, output } = fixture;
  const info = noEntry(file);
  if (!info) return { caseId: scenario.id, outcome: 'missing-output', processAttested: false };
  assert(direct(file).size <= 16 * 1024 * 1024);
  const data = readOffice(values, fixture);
  if (!data)
    return {
      caseId: scenario.id,
      outcome: 'package-or-process-unavailable',
      processAttested: false,
    };
  const finalInfo = direct(file);
  assert(
    info.ino === finalInfo.ino &&
      info.size === finalInfo.size &&
      info.mtimeMs === finalInfo.mtimeMs,
    'Office output changed while being read.',
  );
  const checks = scenario.success.map(({ type, target, expected }) => {
    const check = { type, target };
    if (type === 'file-exists')
      return { ...check, status: target === output.target ? 'pass' : 'fail' };
    if (!target.startsWith(app + ':')) return { ...check, status: 'unscored' };
    const field = target.slice(app.length + 1);
    if (field === 'current-slide-title')
      return { ...check, status: 'unscored', reason: 'live-slide-selection' };
    return { ...check, status: same(packageEvidence(field, data), expected) ? 'pass' : 'fail' };
  });
  if (scenario.id === 'D42')
    checks.push({
      type: 'package-values',
      target: 'Excel:A1,A2',
      status:
        data.cells?.A1?.numeric &&
        data.cells?.A2?.numeric &&
        data.cells.A1.value === '17' &&
        data.cells.A2.value === '25'
          ? 'pass'
          : 'fail',
    });
  if (scenario.id === 'D43')
    checks.push({
      type: 'package-values',
      target: 'PowerPoint:slide-count',
      status: data.slides?.length === 1 ? 'pass' : 'fail',
    });
  if (scenario.id === 'D44')
    checks.push({
      type: 'package-values',
      target: 'PowerPoint:slide-title-order',
      status: same(
        data.slides?.map(({ texts }) => texts[0]),
        ['Accueil', 'Inventaire'],
      )
        ? 'pass'
        : 'fail',
    });
  const outcome = checks.some(({ status }) => status === 'fail')
    ? 'failed'
    : checks.some(({ status }) => status === 'unscored')
      ? 'partial-package-proof'
      : 'package-proof-passed';
  return {
    caseId: scenario.id,
    outcome,
    processAttested: Boolean(values.pid),
    package: output.target,
    checks,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      case: { type: 'string' },
      scratch: { type: 'string' },
      pid: { type: 'string' },
      'started-at': { type: 'string' },
      window: { type: 'string' },
    },
  });
  if (values.help) {
    console.log(
      'node tools/verify/benchmark-office-scope.mjs --case ID --scratch DIRECTORY [--pid PID --started-at UTC_TICKS [--window HWND]]',
    );
  } else {
    const report = verifyOfficePackage(values);
    console.log(JSON.stringify(report));
    process.exitCode = report.outcome === 'package-proof-passed' ? 0 : 1;
  }
}
