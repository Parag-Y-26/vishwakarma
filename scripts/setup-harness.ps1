$ErrorActionPreference = 'Stop'

$REPO_URL = 'https://github.com/deepseek-ai/deepseek-harness.git'
$PINNED_SHA = 'da0d9842537f4ce472691d53ad9467eaa5a0b0a8'
$TARGET_DIR = 'harness'

function Invoke-Checked {
  param(
    [Parameter(Mandatory = $true)][string]$Description,
    [Parameter(Mandatory = $true)][scriptblock]$Command
  )
  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw "$Description failed with exit code $LASTEXITCODE"
  }
}

if (-not (Test-Path -Path (Join-Path $TARGET_DIR '.git') -PathType Container)) {
  Write-Host "Cloning DeepSeek Harness into $TARGET_DIR..."
  Invoke-Checked 'git clone' { git clone $REPO_URL $TARGET_DIR }
}

Push-Location $TARGET_DIR
try {
  Invoke-Checked 'git fetch' { git fetch origin }
  Invoke-Checked 'git checkout' { git checkout $PINNED_SHA }

  Write-Host "Installing and building pinned DeepSeek Harness ($PINNED_SHA)..."
  Invoke-Checked 'pnpm install' { pnpm install }
  Invoke-Checked 'pnpm run build' { pnpm run build }
}
finally {
  Pop-Location
}

Write-Host 'DeepSeek Harness ready. Launch with: cd harness; pnpm dsh web'
