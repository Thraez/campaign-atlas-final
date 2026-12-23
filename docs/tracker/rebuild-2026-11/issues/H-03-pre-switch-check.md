# H-03 Pre-switch safety check

Status: open
Blocked by: H-02
Size: S

The repo holds only test content, history included, and every scan passes per campaign.

## Ready

- Every scan per campaign: any green `check` or `send` run of "Send a private site" proves it.
- Synced notes in the files: `check-vault-content` is one of those scans.
- Synced notes in the history: this must print nothing. It did on 2026-12-23 for `origin/main`:

      git log --all -G'source: *"?vault' --format='%h %ad %s' -- content content-next

## Left

- Run both again right before H-04. The marker is on synced notes only: look over
  the maps and pictures in `content/` by eye.
