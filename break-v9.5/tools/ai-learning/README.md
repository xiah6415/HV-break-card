# Neural rally-value experiment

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
