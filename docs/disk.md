# Disk space

Building with agents fills disks fast: every workspace has its own `node_modules` and build output, browsers for tests,
caches of every package manager, container images, and outputs you paid for (renders, generated media). The usual
cleanup tools either delete too much (anything ignored by git, including paid outputs) or too little (they ask about
every folder).

## The rules

| Kind | Examples | What happens |
| --- | --- | --- |
| **A: rebuildable** | `node_modules`, `.next`, `dist`, `.venv`, `target`, test reports | Deleted when its workspace expired and nothing uses it. Below the minimum free space, also before it expires |
| **B: work** | Unmerged commits, uncommitted changes, unknown ignored files | Never deleted. Expired workspaces go to `ws.mjs finish`, which archives unmerged work and moves unknown files to `~/Outputs` first, or refuses; refusals are listed for you |
| **C: kept** | `~/Outputs`, workspaces labeled `"keep": true`, every tracked file | Never touched |

"Nothing uses it" means no process runs inside it, nothing listens on its port, and no container mounts it.
Free space comes from `df`. `du` counts copy-on-write clones twice on APFS, so its numbers in the report are estimates.

## Set it up

`machine/mac/setup.sh` and `machine/linux/setup.sh` install it. By hand:

```bash
mkdir -p ~/.kit && cp machine/kit-clean.mjs ~/.kit/ && cp machine/disk.example.json ~/.kit/disk.json
node ~/.kit/kit-clean.mjs            # preview: a report in ~/.kit/reports/, nothing deleted
node ~/.kit/kit-clean.mjs --apply    # clean up
```

It runs daily with `--apply` and hourly with `--check` (launchd on macOS, systemd timers on Linux). `--check` writes the
free space to `~/.kit/state/disk.json`; the SessionStart hook reads it and tells Claude when space is low, and
`ws.mjs new` refuses a new workspace below its own minimum (15 GB by default).

## Settings (`~/.kit/disk.json`)

| Key | Default | Means |
| --- | --- | --- |
| `roots` | `["~/code"]` | Folders that hold your repositories and workspaces |
| `keep` | `["~/Outputs"]` | Never touched |
| `minFreeGB` | 50 | Below this, clean rebuildable folders of unexpired workspaces too, and notify |
| `defaultTtlDays` | 7 | Lifetime of a workspace without a label |
| `cacheIdleDays` | 3 | Caches in a main checkout untouched for this long are deleted |
| `docker` | on | Build cache older than `buildCacheKeepDays` (7), untagged images, and volumes labeled `kit.workspace=<folder>` whose folder is gone and that no container uses |
| `caches` | Homebrew, pnpm, uv | Shared caches pruned with their own commands |
| `notify` | desktop, ntfy | Where low-space notices go |
| `volume` | `~` | The disk whose free space counts |
| `reviewWeekday` | 1 (Monday) | The day a notice lists the workspaces waiting for you, even with enough space |
| `freeFrom` | | WSL only: a file a Windows task writes with the Windows drive's free space |
