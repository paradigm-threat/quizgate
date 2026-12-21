# QuizGate data plane

Intake at `https://api.quizgate.app` serves device profiles, parent sign-in, and parent MCP. It queues parent settings changes for the batch drain. The Relay gateway writes those changes through `admin_put_profile` and accepts opt-in day aggregates from tablets through `batch_stats` on the `quizgate-users` tip. The old Intake sync route returns HTTP 410 unless legacy sync is explicitly enabled.

See the [data-plane contract](../docs/DATA_PLANE.md) and [SMTP setup](../docs/EMAIL.md).

```bash
npm test          # unit tests and loopback Intake regression
npm run intake    # default port 8791
npm run batch     # drain queued profile changes and curation jobs
```

The loopback test uses a temporary tip checkout and a fixture mail transport. It exercises parent verification, device profile reads, parent scope, job enqueueing, MCP, and continued service after an SMTP failure. Verify delivery and gateway writes in staging with staging credentials before deploying.
