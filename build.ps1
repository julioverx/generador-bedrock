$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$srcDir = Join-Path $root 'addons\VillaEsmeralda_BP'
$distDir = Join-Path $root 'dist'
$excludedExts = @('.zip', '.mcaddon', '.mcpack')

if (-not (Test-Path -LiteralPath $srcDir)) {
    throw "Source directory not found: $srcDir"
}

if (-not (Test-Path -LiteralPath $distDir)) {
    New-Item -ItemType Directory -Path $distDir -Force | Out-Null
}

$sourceFiles = @(Get-ChildItem -LiteralPath $srcDir -Recurse -File | Where-Object {
    $excludedExts -notcontains $_.Extension.ToLowerInvariant()
})

if ($sourceFiles.Count -eq 0) {
    throw "No source files found in $srcDir"
}

function Build-LinuxZip($outputPath, $files, $baseDir, $entryPrefix) {
    if (Test-Path -LiteralPath $outputPath) {
        Remove-Item -LiteralPath $outputPath -Force
    }
    $prefixLen = $baseDir.TrimEnd('\').Length + 1
    $zip = [System.IO.Compression.ZipFile]::Open($outputPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in $files) {
            $relPath = $file.FullName.Substring($prefixLen) -replace '\\', '/'
            $entryName = if ([string]::IsNullOrEmpty($entryPrefix)) { $relPath } else { "$entryPrefix/$relPath" }
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip,
                $file.FullName,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    } finally {
        $zip.Dispose()
    }
}

$mcaddonPath = Join-Path $distDir 'VillaEsmeralda_BP.mcaddon'
$pebbleZipPath = Join-Path $distDir 'VillaEsmeralda_BP_PebbleHost.zip'

Build-LinuxZip $mcaddonPath $sourceFiles $srcDir ''
Build-LinuxZip $pebbleZipPath $sourceFiles $srcDir 'behavior_packs/VillaEsmeralda_BP'

Write-Output "=== BUILD SUMMARY ==="
foreach ($out in @($mcaddonPath, $pebbleZipPath)) {
    $item = Get-Item -LiteralPath $out
    Write-Output ""
    Write-Output ("File: " + $item.Name + " (" + [math]::Round($item.Length / 1KB, 2) + " KB / " + $item.Length + " bytes)")
    $z = [System.IO.Compression.ZipFile]::OpenRead($out)
    try {
        foreach ($e in $z.Entries) {
            Write-Output ("  - " + $e.FullName + " (" + $e.Length + " bytes)")
        }
    } finally {
        $z.Dispose()
    }
}
