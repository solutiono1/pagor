# ROADMAP - living

## Now - post-audit build roadmap (added 8 Dec 2026)

Everything below came out of the full-repo security audit and the wallet
architecture rework session. Checked items are done, verified live, and on
`main`. Unchecked items are what's next, in the order we agreed on.

### Done this session

- [x] Full repo security audit: fixed a Google-sign-in account-takeover bug,
      missing ownership checks on plaintext payroll endpoints, a
      disclosure-proof signature not binding to its displayed fields, a
      degenerate-address bug in `ValidCashaddr`, and a payroll-result data
      race.
- [x] Full `edj` -> `pagor` identifier rename: Go module path, env vars,
      CLI, localStorage keys, docs. Clean break, no migration shims.
- [x] Wallet architecture rework: viewing an address/balance no longer
      needs the passphrase (only signing a send does); real multi-chain
      EVM key (create/import, one key for Arc + Base, verified
      byte-for-byte against ethers.js); onboarding chain picker
      (BCH / EVM / both, one shared passphrase); Wallet tab reads as one
      multi-chain wallet, not three separate connect/unlock states; an
      "Add missing chain" flow for accounts that only set up one chain;
      the passphrase prompt is now fully contextual (a modal that only
      appears at Send, confirmed to stay unlocked for the rest of the
      session once entered correctly -- no re-prompting); backup/lock
      moved to Settings.
- [x] Removed the Portfolio "Your balance" card and the Wallet tab's
      redundant "Balances" card and "Receive" button (all dead duplication
      once the above landed).

### Pending your action (not something I can do myself)

- [ ] **Railway**: rename the `EDJ_*` env vars to `PAGOR_*` on `pagor-api`,
      `pagor-api-v2` and `pagor-api-legacy` (exact list given earlier in
      this conversation), then run `railway config apply` so the build
      command change (`./cmd/edj` -> `./cmd/pagor`) actually takes effect.
      Until both are done, the next deploy builds fine but comes up with
      empty BCH addresses/xpub.
- [ ] Confirm the above is done before the next production deploy.

### Next up (agreed to start now)

- [ ] **Payroll: real signing and broadcast.** Today a payroll run can be
      uploaded and drafted (`PayoutResult` reporting exists), but nothing
      actually signs and sends the payouts yet. Wire the review -> build ->
      sign -> broadcast flow (same shape as the BCH Send panel) into the
      Payroll page, driven by the same contextual unlock modal.
- [ ] **Send to any address on any supported chain.** BCH send already
      works end-to-end. EVM signing/broadcast primitives are real and
      tested (`evm-kit.js`, `wallet-adapter.js`'s `EvmAdapter`) but aren't
      wired into a Send UI yet -- the Send panel is still BCH-only.
- [ ] **Incoming funds visibility.** A recipient's Pagor wallet should
      clearly show funds that landed from a payroll payout, not just the
      sender's side of the history.

### Later (explicitly deferred, in this order)

- [ ] **Multi-user hardening** once real money is moving: load-tested rate
      limiting, and a real security-review pass on the Supabase schema/RLS
      (not a rebuild -- the account/session/store layer already supports
      many users).
- [ ] **Cross-chain payment bridging**: payer pays in whichever chain they
      have, payee receives in whichever chain they chose. Explicitly a
      later phase, after send/payroll are solid.
- [ ] **Post-quantum research**: secp256k1 and Ed25519 are both broken by a
      sufficiently large quantum computer. Watch-and-plan, not urgent --
      PQ wallet standards aren't settled yet. Research properly once the
      above is done, not bolted on half-understood now.

### Smaller flagged items, not yet acted on

- [ ] `cmd/pagor/main.go` CORS defaults to `*` when `PAGOR_PUBLIC_ORIGIN` is
      unset. Not a CSRF hole given the bearer-token model, but worth
      tightening before it matters more.
- [ ] `web/static/signer.js` has a dead `context.mgr` branch for
      device-wallet signing that's currently unreachable -- harmless, just
      a sign that feature isn't wired up.

---

## Status - 22 Nov 2026 (historical)

BCH BLAZE 2026 ended at 14:00 UTC. pagor was not submitted. The build is live at `https://pagor-b48.pages.dev` with the API on Railway and Supabase.

Remaining before reuse: Google sign-in smoke test, one real BCH mainnet transaction, chipnet covenant txid, EMBER banner, demo video, deck, build-in-public posts.

## Now - v1 (completed build, not submitted)


1. Private claim links with a configured receiving address (xpub-derived fresh addresses post-v1)
2. CSV payroll with unlinkable payouts
3. PUSD privacy route (token → BCH → CashFusion → token)
4. Signed disclosure proof
5. SDK stub
6. Live demo + banner + deck + Media video + Community Choice address

## Next hackathons

- Shortlist BCH grants, stablecoin B2B payments, privacy, and fintech infrastructure events.
- Keep the demo, deck and video reusable. Refresh the public link and txid for each submission.
- Record target event and deadline in `DECISIONS.md` before building.

## V2

See `V2-PLAN.md` for the concrete milestones.

## After submission - v2+
- CashToken-aware mixing / covenanted privacy pools
- ZK feasibility research on BCH (verify Verifier.cash claims first)
- MCP / agent payments (x402-style) over BCH
- More stablecoin partners, SDK integrations, wallets
- Evolve with BCH upgrades and ecosystem feedback

## Later (parked, not this year)
- Expansion to other chains via the chain-agnostic core adapter - a separate conversation.

## Timing rules from the Kick-off stream (recorded)
- Get a demo public early and promote it - judges explicitly said early-noise projects get noticed and discussed (~107:24).
- Leave at least one day for final tweaks or unavoidable delays (~106:02).
- TokenHunt challenges (Paytaca, Consensus.cash) were available immediately; collect what we can (~106:36).
- Shipping something imperfect beats waiting for perfect (~104:21).

## Research loop (continuous)
- Re-check BCH docs, podcast, X/Telegram/Reddit, reports for new gaps and pain points
- Update `DECISIONS.md` and `SPEC.md` when evidence changes a decision
