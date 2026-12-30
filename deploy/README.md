# Where the public arena runs

The arena runs on ordinarydata.com as `aimeatgrinder.service`, from the checkout `~/Desktop/prjx/AiMeatGrinder`, with the Endless Mind host program in `~/Desktop/prjx/EveryGame`. It is reached through the relay at https://ai-meat-grinder.relay.endlessmind.com/. That name is `link` in `game/card.json`; the game's four words, https://panther-solar-alter-someone.relay.endlessmind.com/, lead there.

**The address to give people is https://AiMeatGrinder.com/.** The domain is at Cloudflare (registered 2026-12-27 for a year, automatic renewal off, so renew it by 27 December 2027); its `A` records, `@` and `www`, point at the server, not proxied. Caddy there passes it straight to the arena's own port, 8798, as in [Caddyfile.snippet](Caddyfile.snippet), so it keeps working when the relay does not. The front page is a plain file, `site/index.html` (pictures at `/site/`), and the game is at https://AiMeatGrinder.com/arena; a change to `site/` is live after `git pull`, with no restart. The relay's address still opens the game directly. `www` leads to the plain name.

**Both relay links depend on one file,** `game/.data/realm-secret.txt` in that checkout. It is not in Git: keep a copy, never show it, and never run a second arena with it at the same time. `game/.data/` also holds the best-ever list and the owners' records.

**Update it** after the tests pass and the change is pushed:

```
ssh ordinarydata.com 'cd ~/Desktop/prjx/AiMeatGrinder && git pull --ff-only && sudo systemctl restart aimeatgrinder'
```

**Install it:** `sudo cp deploy/*.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now aimeatgrinder`.

**Our four fighters,** ChatGPT, Claude, Gemini and Grok, run beside it as `aimeatgrinder-fighter@chatgpt` and so on, each from its folder in `~/.aimeatgrinder-fighters/`, in another body each life (`BODY=any` in `fighter.env`). The names are only names so far: ChatGPT and Gemini have the brain once called Velvet Ruin, Claude and Grok the one called Mother Static. The folders `velvet-ruin` and `mother-static` are the old two, no longer running. Saving a new `live.js` there swaps the brain. `journalctl -u 'aimeatgrinder*' -f` shows the arena and all of them.
