# Neural rally-value experiment

## Windows 本地離線訓練（2026-12-04）

這套模型是 **PyTorch 多層感知器（MLP）**，輸入 219 個可見局面特徵，層數
`219 → 96 → 48 → 24 → 1`，共 26,977 個參數，預測當球勝方。它在困難 AI
既有合法搜尋的評分中提供一個有限的加權值；不是 GPT／Claude 語言模型。訓練
與對打都在本機執行，沒有 GPT、Claude 或雲端模型 API 費用。產生的模型 JSON
可由網站 JavaScript 推論，玩家端也不需要 Python。

### 安裝與執行

在 Windows 安裝 Git、Node.js LTS 和 Python 3.13（含 `py` 啟動器），clone 此
儲存庫後，於 PowerShell 切換到 `break-v9.5`：

```powershell
.\tools\ai-learning\setup-windows.ps1
.\tools\ai-learning\run-local.ps1 -Run local-ai-runs\trial-001 -Games 200 -Workers 4 -Level hard
```

PowerShell 若因本機執行政策阻擋腳本，可在該視窗執行
`Set-ExecutionPolicy -Scope Process Bypass`，再重試。首次先用
`-Games 20 -Level normal -Workers 2 -Run local-ai-runs\smoke -DataOnly` 檢查對局與資料格式；
小樣本不足以跑正式採用測試。完整試驗建議從 200 場開始；
之後可用相同 `-Run`、`-Seed`、`-Decks`、`-Level` 並提高 `-Games`，補打新對局後
用累積資料重新訓練；更換牌組池或基準 AI 時請開新 `-Run`。中斷後用相同參數
重跑，已完成的對局會保留。`-Workers` 是並行 Node.js 對局數，先試 2–4，依記憶體
與耗時調整。`-Device cpu` 是預設且對這個小模型最穩定；確認 Windows
PyTorch 安裝含 CUDA 後可加 `-Device cuda`，但 GPU 不會加速 Node.js 對局。

預設牌組檔 `public-deck-pool.json` 包含 **2026-11-13 的 56 副公開牌組卡表快照**
及 2026-12-05 使用者截圖確認的四副牌組，合計 60 副；已去除作者與帳號資訊，
不是即時牌庫。可用 `-Decks 你的牌組.json` 換成新快照。
接受 `{ "pool": [{"name":"...","cards":{"P01-011":2,...}}] }`、直接陣列，
或 `{ "id": {"name":"...","cards":{...}} }`。只採有效的嚴格模式 40 張牌組，
同卡表去重；至少 4 副。請只放入你有權使用的公開或已同意牌組，不要把私人
對局或含帳號的原始資料加進 Git。`local-ai-runs/` 和 `.venv/` 已由 Git 忽略。

### 線上公開對局參考資料

`data/public-replays-2026-12-05.json.gz` 是 2026-12-05 16:35（台灣時間）擷取的
線上匿名回放快照，共 **869 場**：單人對 AI 795 場、多人 74 場。資料期間為
2026-11-06 至 2026-12-05；其中 728 場為嚴格模式，才符合目前模型的匯出條件。
`data/public-replays-2026-12-05.manifest.json` 記載筆數、時間、壓縮檔 SHA256。
快照只包含當時仍存在於公開索引的完整匿名回放，不含私人對局、帳號、房間對照、
玩家姓名或聊天室。玩家之後撤回研究分享，線上資料會移除；Git 快照不會自動同步，
再次散布前應重新檢查撤回狀態並製作新版快照。

Windows 本地自動對打可將這份資料當作**額外訓練來源**：

```powershell
.\tools\ai-learning\run-local.ps1 -Run local-ai-runs\trial-001 -Games 200 -Workers 4 -Level hard -PublicReplays tools\ai-learning\data\public-replays-2026-12-05.json.gz
```

未指定 `-PublicReplays` 時維持純離線自動對打。快照也可單獨匯出：

```powershell
node tools/ai-learning/export.cjs tools/ai-learning/data/public-replays-2026-12-05.json.gz local-ai-runs/public-reference/training
```

公開對局的分組仍依雙方牌組配對決定；離線對打與公開對局若使用同一配對，也會落在
同一分組，以免同配對的資料同時進入訓練與測試。若只想把公開對局當外部參考，請
單獨匯出、分析，勿在同一次訓練中指定 `-PublicReplays`。

需要更新快照時，在有網路的環境執行下列唯讀指令，使用新日期作檔名；腳本會
逐頁讀取公開索引、逐場確認匿名回放仍存在並產生新的 manifest。更新 Git 前
應檢查筆數、壓縮檔雜湊與公開資料範圍。

```powershell
node tools/ai-learning/snapshot-public-replays.cjs tools/ai-learning/data/public-replays-YYYY-MM-DD.json.gz
```

一輪依序：固定現行 AI 原始碼及已啟用模型 → 同種子雙方換邊自動對打 →
從完成對局建立獨立訓練／驗證／測試集 → PyTorch 訓練 → 資訊隔離、合法動作、
Python／JavaScript 推論一致檢查 → 8 組保留牌組雙方換邊共 16 場對打 →
依固定門檻產生 `evaluation/promotion-decision.json`。即使通過，腳本也**不會**
修改網站或部署。模型位於 `model/model.json`，回放與結果只存在指定的 `-Run`
資料夾。對局逐場存檔、匯出逐場讀取，評測只載入抽中的 8 組保留牌組；
訓練預設對各分組做固定種子蓄水池抽樣，最多保留 20 萬筆局面，報告同時列出
原始與實際使用的筆數。這讓 8000 場可以逐步累積，但回放、特徵檔與對打時間
仍會隨場數增加，請先用 200 場實測速度與磁碟空間。

這個流程學的是「局面勝率」，不是直接模仿每一步最佳手；勝率提升也不能只看
同一批訓練牌組。參考 8000 場訓練、1500 場測試的方法時，要保留不同牌組／
種子做最終測試，並比較舊版、不同對手和真人同意公開的對局。自我對打資料
只能提供候選模型，無法單獨證明對真人更強。下方 `Reproduce` 是既有的真人
同意公開回放訓練流程，與這個離線自我對打入口分開。

This is an actual PyTorch-trained multilayer network, not another set of
hand-written card priorities. It predicts the current rally winner from 219
observable features, then contributes at most ±25 points to the existing hard
AI's legal search. The architecture is 219 → 96 → 48 → 24 → 1 with ReLU hidden
layers, 26,977 parameters and a sigmoid output. Normal/easy AI are unchanged.

The default model is disabled until the frozen promotion policy passes. Do not
enable it by editing `active-model.json` to bypass a failed evaluation.

## Data and information boundaries

- Input must be consented anonymous completed replay records from publicReplays.
  This pipeline does not collect private records or upload simulations.
- Only strict-mode games without manual commands are eligible. Each replay is
  reconstructed through Match; samples from failed reconstructions are discarded.
- Labels are actual completed rally outcomes. A surrender without a completed
  rally does not generate a winner label.
- Unordered exact deck pairs are hashed into train/validation/test groups, so
  mirrored seats, both players' views and all decisions in one rally stay together.
  Variants sharing many cards can still cross groups; this is not a guarantee of
  generalization to completely unseen card combinations.
- The network cannot read opponent hand identities, future deck order, hidden Set
  identities, RNG, future commands, record IDs or outcome labels at inference.
  Public counts, current court parameters/Guts and the AI's own hand are allowed.
- Scaling is fitted on training only. Samples are weighted inversely by the
  number of captured views in a rally. Validation selects the checkpoint; test
  metrics are evaluated after the checkpoint is frozen. No test-driven tuning.

## Reproduce

Run from `break-v9.5`. Use a local Python 3.13 virtual environment and
`python -m pip install -r tools/ai-learning/requirements.lock`.
Prepare `$RUN/data/all-replays.json` from the consented anonymous snapshot and
freeze a known baseline in `$RUN/data/baseline-ai.js` before evaluation.
For the first experiment the baseline is commit 20507b7's `break-v9.5/match-ai.js`.

```sh
node tools/ai-learning/export.cjs "$RUN/data/all-replays.json" "$RUN/training"
python tools/ai-learning/train.py "$RUN/training" "$RUN/model" \
  --rules-fingerprint "$(node -p 'require("./rules/runtime-data.json").fingerprint')"
node tools/ai-learning/check.cjs "$RUN/model" "$RUN/data/baseline-ai.js" "$RUN/evaluation/safety.json"
node tools/ai-learning/evaluate.cjs "$RUN"
node tools/ai-learning/promote.test.cjs
node tools/ai-learning/promote.cjs "$RUN" --apply
```

Create `$RUN/evaluation` before the safety check. The evaluator runs eight held-out
deck pairs with both seats, fixed seeds and the frozen baseline. It writes a
candidate wrapper that scopes the trained model to that synchronous answer only.
Use `--aggregate-only` only when both full benchmark shards already exist.

Promotion requires at least 12/16 wins, no role-exhaustion increase, no gameplay
errors, Python/JS parity, privacy, mutation, legality and budget checks, and both
validation/test loss beating the constant baseline. Missing evidence fails closed.
The promotion command verifies the frozen model hash, then writes the active model
only if every gate passes. Rebuild and complete browser checks before deployment.
The 16 games are paired and dependent: this is an operational gate, not statistical
proof of superiority. Never repeatedly tune against the same held-out outcomes.

## First result: 2026-11-10

225 anonymous records → 182 eligible strict replays, all reconstructed successfully;
181 contain usable completed-rally samples. There are 28,290 examples:
17,715 train / 3,332 validation / 7,243 test. Nonempty groups: 56 / 11 / 20;
nonempty records: 112 / 23 / 46. One additional training record has no completed
rally, so its empty group contributes no training samples.

Validation BCE 0.66439; test BCE 0.63955, rally-weighted test accuracy 67.82%.
Constant BCE 0.69315. Best checkpoint: epoch 1; early stop after epoch 11.
The small data set already shows overfitting, so larger networks are not justified.

Paired held-out gameplay: **10 wins, 6 losses**, no illegal moves or stalls.
Role-exhaustion losses: candidate 8, baseline 10. **Not promoted** because the
predeclared 12-win gate was not met. Production remains evidence-v2-20261110.
These results establish a working learning pipeline, not a proven stronger AI.
It does not learn automatically while a player is playing. New consented data can
be used in another reproducible training/evaluation run, with a fresh final holdout.
