$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$bpSrc = Join-Path $root 'addons\VillaEsmeralda_BP'
$discordSrc = Join-Path $root 'addons\VillaEsmeralda_Discord_BP'
$rpSrc = Join-Path $root 'addons\VillaEsmeralda_RP'
$betterFpsSrc = Join-Path $root 'addons\Better_FPS_RP'
$permSrc = Join-Path $root 'addons\pebblehost_config\permissions.json'
$distDir = Join-Path $root 'dist'
$excludedExts = @('.zip', '.mcaddon', '.mcpack')

foreach ($req in @($bpSrc, $discordSrc, $rpSrc, $betterFpsSrc, $permSrc)) {
    if (-not (Test-Path -LiteralPath $req)) {
        throw "Required source path missing: $req"
    }
}

if (-not (Test-Path -LiteralPath $distDir)) {
    New-Item -ItemType Directory -Path $distDir -Force | Out-Null
}

# Remove obsolete dist filenames from earlier versions
foreach ($old in @('VillaEsmeralda_BP.mcaddon', 'VillaEsmeralda_BP_PebbleHost.zip')) {
    $oldPath = Join-Path $distDir $old
    if (Test-Path -LiteralPath $oldPath) {
        Remove-Item -LiteralPath $oldPath -Force
    }
}

function Add-DirToZip($zip, $sourceDir, $entryPrefix) {
    $prefixLen = $sourceDir.TrimEnd('\').Length + 1
    $files = @(Get-ChildItem -LiteralPath $sourceDir -Recurse -File | Where-Object {
        $excludedExts -notcontains $_.Extension.ToLowerInvariant()
    })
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
}

function Add-Utf8TextToZip($zip, $entryName, $text) {
    $entry = $zip.CreateEntry($entryName, [System.IO.Compression.CompressionLevel]::Optimal)
    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    $sw = New-Object System.IO.StreamWriter($entry.Open(), $utf8NoBom)
    try {
        $sw.Write($text)
    } finally {
        $sw.Close()
    }
}

function New-ZipArchive($path) {
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    return [System.IO.Compression.ZipFile]::Open($path, [System.IO.Compression.ZipArchiveMode]::Create)
}

# 1. Local / Importable Core .mcaddon (BP + RP, NO @minecraft/server-net dependency)
$coreMcaddonPath = Join-Path $distDir 'VillaEsmeralda_Core.mcaddon'
$zCore = New-ZipArchive $coreMcaddonPath
try {
    Add-DirToZip $zCore $bpSrc 'VillaEsmeralda_BP'
    Add-DirToZip $zCore $rpSrc 'VillaEsmeralda_RP'
} finally {
    $zCore.Dispose()
}

# 2. Fast Script-Only PebbleHost Update Zip (VillaEsmeralda_BP + VillaEsmeralda_Discord_BP)
$bpOnlyZipPath = Join-Path $distDir 'VillaEsmeralda_BP_Only.zip'
$zBp = New-ZipArchive $bpOnlyZipPath
try {
    Add-DirToZip $zBp $bpSrc 'behavior_packs/VillaEsmeralda_BP'
    Add-DirToZip $zBp $discordSrc 'behavior_packs/VillaEsmeralda_Discord_BP'
} finally {
    $zBp.Dispose()
}

# 3. Complete One-Upload PebbleHost Bundle (BP + Discord BP + RP + permissions + world pack JSONs)
$wbpJson = @'
[
  {
    "pack_id": "a2b13f89-4e78-4a92-b521-82782b6b1001",
    "version": [36, 2, 0]
  },
  {
    "pack_id": "c9d4e812-7a3b-4f19-9e6c-2b5a8d1f3001",
    "version": [1, 0, 0]
  },
  {
    "pack_id": "a1b2c3d4-e5f6-4a1b-9c2d-3e4f5a6b7c8d",
    "version": [1, 2, 0]
  },
  {
    "pack_id": "f65e943a-2128-4da8-9196-e9bf5b86739d",
    "version": [1, 5, 0]
  }
]
'@

$wrpJson = @'
[
  {
    "pack_id": "a2b13f89-4e78-4a92-b521-82782b6b2001",
    "version": [1, 0, 6]
  },
  {
    "pack_id": "c3d4e5f6-a1b2-4c3d-9e4f-5a6b7c8d9e0f",
    "version": [1, 2, 0]
  },
  {
    "pack_id": "9071b6bc-915d-4d26-8486-05bb8db48762",
    "version": [1, 5, 0]
  },
  {
    "pack_id": "295d959b-9c71-4e73-9056-76c00a63514c",
    "version": [1, 9, 1]
  },
  {
    "pack_id": "36dd24b2-1791-4331-966b-94f885294833",
    "version": [2, 0, 0]
  },
  {
    "pack_id": "9b7b2a9c-0e9c-4c8f-bb9f-b13e4b34271a",
    "version": [1, 2, 1]
  },
  {
    "pack_id": "5af785d1-32fa-4098-baf3-be202c719d99",
    "version": [1, 3, 0]
  }
]
'@

$fullZipPath = Join-Path $distDir 'VillaEsmeralda_PebbleHost_Full.zip'
$zFull = New-ZipArchive $fullZipPath
try {
    Add-DirToZip $zFull $bpSrc 'behavior_packs/VillaEsmeralda_BP'
    Add-DirToZip $zFull $discordSrc 'behavior_packs/VillaEsmeralda_Discord_BP'
    Add-DirToZip $zFull $rpSrc 'resource_packs/VillaEsmeralda_RP'
    Add-DirToZip $zFull $betterFpsSrc 'resource_packs/Better_FPS_RP'
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zFull,
        $permSrc,
        'config/default/permissions.json',
        [System.IO.Compression.CompressionLevel]::Optimal
    ) | Out-Null
    Add-Utf8TextToZip $zFull 'worlds/world/world_behavior_packs.json' ($wbpJson.Trim() + "`n")
    Add-Utf8TextToZip $zFull 'worlds/world/world_resource_packs.json' ($wrpJson.Trim() + "`n")
} finally {
    $zFull.Dispose()
}

# 4. Standalone Patched Better FPS Zip for PebbleHost (resource_packs/Better_FPS_RP + world_resource_packs.json)
$betterFpsZipPath = Join-Path $distDir 'Better_FPS_Patched_PebbleHost.zip'
$zBfps = New-ZipArchive $betterFpsZipPath
try {
    Add-DirToZip $zBfps $betterFpsSrc 'resource_packs/Better_FPS_RP'
    Add-Utf8TextToZip $zBfps 'worlds/world/world_resource_packs.json' ($wrpJson.Trim() + "`n")
} finally {
    $zBfps.Dispose()
}

# 5. Standalone VillaEsmeralda_RP Music Zip for PebbleHost (resource_packs/VillaEsmeralda_RP + world_resource_packs.json)
$rpMusicZipPath = Join-Path $distDir 'VillaEsmeralda_RP_Music_PebbleHost.zip'
$zRpMusic = New-ZipArchive $rpMusicZipPath
try {
    Add-DirToZip $zRpMusic $rpSrc 'resource_packs/VillaEsmeralda_RP'
    Add-Utf8TextToZip $zRpMusic 'worlds/world/world_resource_packs.json' ($wrpJson.Trim() + "`n")
} finally {
    $zRpMusic.Dispose()
}

Write-Output "=== BUILD SUMMARY ==="
foreach ($out in @($coreMcaddonPath, $bpOnlyZipPath, $fullZipPath, $betterFpsZipPath, $rpMusicZipPath)) {
    $item = Get-Item -LiteralPath $out
    $z = [System.IO.Compression.ZipFile]::OpenRead($out)
    try {
        Write-Output ("  " + $item.Name + " -> " + [math]::Round($item.Length / 1KB, 2) + " KB (" + $z.Entries.Count + " entries)")
    } finally {
        $z.Dispose()
    }
}
