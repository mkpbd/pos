# OPS1 — safety group of the gap report (2 January 2027)

Base: `a0ad691e` on `phase-8-ai`. Items A1, A2, F1, G1, G2, G3 of `docs/GAP_REPORT_2027-01-02.md`.

| Item | Result | Main files |
|---|---|---|
| A1 | 18 PHP packages and `ws` updated; weekly audit | `backend/composer.lock`, `backend/pdf-renderer/package-lock.json`, `.github/workflows/security-audit.yml` |
| A2 | Uploaded files in the nightly backup; on by default; interrupted runs are closed and reported | `System/Infrastructure/Backups/UploadedFilesMirror.php`, `PerformBackup.php`, migration `2027_02_10_100000` |
| G1 | One update command; warnings about a half-done update | `deploy/scripts/update.sh`, `ReleaseState.php`, `pos:status` |
| G2 | `GET /health/jobs` (public), e-mail, notice in the admin | `JobsHealth.php`, `HeartbeatCommand.php`, `QueueWorkerActivity.php`, `jobs-stopped-notice.tsx` |
| G3 | `pos:install`, warning about demo accounts, go-live list | `InstallCommand.php`, `CreatePlatformAdmin.php`, `DemoAccounts.php` |
| F1 | Salaries, lost stock, till differences in *Profit and loss*; whole months compared with whole months | `ProfitAndLossReport.php` |

Review: 3 readers, 21 findings (4 high), all fixed and covered by tests or by the trial runs of `update.sh`.

Known, not changed:
- `deploy/scripts/release.sh` keeps old web files by build date only, so the files of a build older than 7 days disappear with the next release (`update.sh` keeps them).
- `docs/USER_MANUAL.bn.md` (TDS / provident fund) says "expense or journal"; as an expense it is counted twice. The report warns.
- Stock lost on the way between stores is not in *Profit and loss*.
