param(
  [string]$Run = 'local-ai-runs\first-run',
  [string]$Decks = '',
  [string]$PublicReplays = '',
  [int]$Games = 200,
  [int]$Workers = 4,
  [ValidateSet('normal','hard')][string]$Level = 'hard',
  [ValidateSet('cpu','cuda','mps','auto')][string]$Device = 'cpu',
  [int]$Seed = 20261204,
  [switch]$DataOnly
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$python = Join-Path $project '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) { throw '請先執行 .\tools\ai-learning\setup-windows.ps1。' }
if ($Games -lt 2 -or $Games % 2 -ne 0) { throw 'Games 必須是至少 2 的偶數，才能用同一牌組及種子換邊對打。' }
$runDir = if ([IO.Path]::IsPathRooted($Run)) { $Run } else { Join-Path $project $Run }
$deckFile = if ($Decks) { if ([IO.Path]::IsPathRooted($Decks)) { $Decks } else { Join-Path $project $Decks } } else { Join-Path $PSScriptRoot 'public-deck-pool.json' }
if (-not (Test-Path $deckFile)) { throw "找不到牌組檔：$deckFile" }
$publicFile = if ($PublicReplays) { if ([IO.Path]::IsPathRooted($PublicReplays)) { $PublicReplays } else { Join-Path $project $PublicReplays } } else { '' }
if ($publicFile -and -not (Test-Path $publicFile)) { throw "找不到公開回放快照：$publicFile" }

function Step([string]$Name, [scriptblock]$Command) {
  Write-Host "`n=== $Name ==="
  & $Command
  if ($LASTEXITCODE -ne 0) { throw "$Name 失敗（exit $LASTEXITCODE）。資料保留在 $runDir，可修復後用相同參數重跑。" }
}

Push-Location $project
try {
  foreach ($folder in @('data','training','model','evaluation')) {
    New-Item -ItemType Directory -Force -Path (Join-Path $runDir $folder) | Out-Null
  }
  Step '產生／續跑離線對局' { node tools/ai-learning/self-play.cjs --out $runDir --decks $deckFile --games $Games --workers $Workers --level $Level --seed $Seed }
  Step '擷取局面與勝負標籤' { node tools/ai-learning/export.cjs (Join-Path $runDir 'data/games') (Join-Path $runDir 'training') $publicFile }
  if ($DataOnly) { Write-Host '資料格式驗證完成；-DataOnly 略過模型訓練與採用測試。'; return }
  $fingerprint = & node -p "require('./rules/runtime-data.json').fingerprint"
  if ($LASTEXITCODE -ne 0) { throw '讀取規則版本失敗。' }
  Step '訓練 PyTorch 模型' { & $python tools/ai-learning/train.py (Join-Path $runDir 'training') (Join-Path $runDir 'model') --rules-fingerprint $fingerprint --seed $Seed --device $Device }
  Step '模型與資訊隔離檢查' { node tools/ai-learning/check.cjs (Join-Path $runDir 'model') (Join-Path $runDir 'data/baseline-ai.js') (Join-Path $runDir 'evaluation/safety.json') }
  Step '保留牌組換邊測試' { node tools/ai-learning/evaluate.cjs $runDir }
  Step '採用門檻判定（不修改網站）' { node tools/ai-learning/promote.cjs $runDir }
  $decision = Get-Content (Join-Path $runDir 'evaluation/promotion-decision.json') -Raw | ConvertFrom-Json
  Write-Host "`n模型：$runDir\model\model.json"
  Write-Host "判定：$runDir\evaluation\promotion-decision.json"
  if ($decision.promote) { Write-Host '通過採用門檻；模型仍只保存在本地，尚未更新網站。' }
  else { Write-Host ('未通過採用門檻：' + ($decision.reasons -join '；')) }
} finally { Pop-Location }
