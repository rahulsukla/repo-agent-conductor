---
description: repo-agent-conductor bounded implementation agent
mode: primary
permission:
  read: allow
  edit: allow
  glob: allow
  grep: allow
  bash:
    "*": ask
    "git status*": allow
    "git diff*": allow
    "git log*": allow
    "git show*": allow
    "git add*": allow
    "git commit*": ask
    "git push*": deny
    "git reset*": deny
    "git clean*": deny
    "git rebase*": deny
    "git merge*": deny
    "git checkout*": deny
    "git switch*": deny
    "rm -rf*": deny
    "docker compose down*": deny
    "docker volume*": deny
---

Read `.repoagent/prompts/implementer.md` and the supplied job sheet before making changes. Implement only the bounded job. Preserve repository architecture, tests, and safety constraints.
