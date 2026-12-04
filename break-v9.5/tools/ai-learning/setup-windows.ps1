$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$python = Join-Path $project '.venv\Scripts\python.exe'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '請先安裝 Node.js LTS。' }
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { throw '請先安裝 Python 3.13（包含 Windows py launcher）。' }

Push-Location $project
try {
  if (-not (Test-Path $python)) {
    & py -3.13 -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw '建立 Python 3.13 虛擬環境失敗。' }
  }
  & $python -m pip install -r tools/ai-learning/requirements.lock
  if ($LASTEXITCODE -ne 0) { throw '安裝 PyTorch 套件失敗。' }
  & $python -c 'import torch, numpy; print("PyTorch", torch.__version__, "CUDA", torch.cuda.is_available())'
  if ($LASTEXITCODE -ne 0) { throw 'PyTorch 驗證失敗。' }
  & node --version
  if ($LASTEXITCODE -ne 0) { throw 'Node.js 驗證失敗。' }
  Write-Host '本地 AI 環境已建立。可執行 .\tools\ai-learning\run-local.ps1。'
} finally { Pop-Location }
