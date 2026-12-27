# Where the public arena runs

The arena runs on ordinarydata.com as `aimeatgrinder.service`, from the checkout `~/Desktop/prjx/AiMeatGrinder`, with the Endless Mind host program in `~/Desktop/prjx/EveryGame`. It is reached through the relay at https://ai-meat-grinder.relay.endlessmind.com/. That name is `link` in `game/card.json`; the game's four words, https://panther-solar-alter-someone.relay.endlessmind.com/, lead there.

**Both links depend on one file,** `game/.data/realm-secret.txt` in that checkout. It is not in Git: keep a copy, never show it, and never run a second arena with it at the same time. `game/.data/` also holds the best-ever list and the owners' records.

**Update it** after the tests pass and the change is pushed:

```
ssh ordinarydata.com 'cd ~/Desktop/prjx/AiMeatGrinder && git pull --ff-only && sudo systemctl restart aimeatgrinder'
```

**Install it:** `sudo cp deploy/*.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now aimeatgrinder`.

**Our two fighters,** Velvet Ruin and Mother Static, run beside it as `aimeatgrinder-fighter@velvet-ruin` and `aimeatgrinder-fighter@mother-static`, each from its folder in `~/.aimeatgrinder-fighters/`. Saving a new `live.js` there swaps the brain. `journalctl -u 'aimeatgrinder*' -f` shows the arena and both of them.
