---
name: ops
description: Runs a production action from ops/actions.yaml (status, smoke test, rollback and the ones you add) through the ops workflow, and checks the result. Use for "roll back the last deploy", "is production healthy", "turn this feature off".
---
1. Find the action's id and grade in ops/actions.yaml. If it is missing or `forbidden`, do not do it, and say why.
2. `risky`: do not run it. Show the person the line to run with the owner's login:
   `GH_CONFIG_DIR=~/.config/gh-owner gh workflow run ops.yml --ref main -f action=<id> -f args="<args>"` (or the Actions tab on GitHub).
   The workflow's first step refuses it when the bot starts it.
3. `read` and `safe` without a `run` script: tell the person the action's `how`.
4. `read` and `safe` with a script: run `gh workflow run ops.yml --ref main -f action=<id> -f args="<args>"`, find the run with
   `gh run list --workflow ops.yml -L 1 --json databaseId,status`, and follow it to the end with `gh run watch <id> --exit-status`.
5. Report a verdict (see the deploy-check skill), not "the workflow passed". After a rollback, read the commit the health endpoint reports and check it is the one you expected. If you could not check, say "not checked".
6. Never: call hosting or cloud CLIs directly, read secret values, change workflow files.
