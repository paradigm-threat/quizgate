# QuizGate data plane

Always-on Intake + batch SI + Relay tip for anonymized per-UUID **standing** profile.

- Public API: **https://api.quizgate.app**
- Day-batches: **Bunny inbox** (`quizgate-users/media-upload.v1.json`)
- Tip repo: `quizgate-users` (branch `users`) — profile only; SI-gated tip writes
- Docs: [`../docs/DATA_PLANE.md`](../docs/DATA_PLANE.md)

```bash
npm test          # node --test
npm run intake    # :8791  (Bunny upload + enqueue; no tip commit)
npm run batch     # drain → done_empty proposals (tip only if APPLY_TIP / admin)
```
