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
- [x] **Payroll: real signing and broadcast.** `/payroll/{id}` is now a
      real review-and-pay page. For the private (client-encrypted) payroll
      the app's own upload form creates, it decrypts locally with the
      payroll's own encryption passphrase, then signs and broadcasts each
      payout for real through `PagorSigner` after the usual wallet unlock
      -- status is tracked per row in this device's storage only, so the
      server still never learns a name, address or amount. SDK-created
      plain runs still go through the existing `GetPayroll`/`PayrollResult`
      API. Also fixed a real bug found along the way: the upload form
      referenced a `#pay-summary` element that didn't exist, so every
      private payroll upload silently failed to show its id.
- [x] **Send to any address on any supported chain.** The Send panel now
      has a chain picker and sends on Arc and Base too, through the EVM
      adapter's real sign/broadcast path (native-asset transfer on Arc,
      ERC-20 `transfer` on Base).

### Pending your action (not something I can do myself)

- [ ] **Railway**: rename the `EDJ_*` env vars to `PAGOR_*` on `pagor-api`,
      `pagor-api-v2` and `pagor-api-legacy` (exact list given earlier in
      this conversation), then run `railway config apply` so the build
      command change (`./cmd/edj` -> `./cmd/pagor`) actually takes effect.
      Until both are done, the next deploy builds fine but comes up with
      empty BCH addresses/xpub.
- [ ] Confirm the above is done before the next production deploy.

### Done this session: Links are now non-custodial, and support Arc/Base

- [x] **Bind Link addresses to the receiving user's own wallet.** Previously
      every BCH Link platform-wide paid into one operator-held address
      (`PAGOR_RECEIVE_ADDRESS`/`PAGOR_TOKEN_ADDRESS`), unrelated to who
      created the link. Fixed:
      1. Added an `EvmAddress` field on the user record, alongside the
         existing `WalletAddress` (BCH) field.
      2. A user's address now auto-registers the moment their browser
         creates or unlocks a Pagor-held key, via `wallet-link-sync.js`
         listening for the existing `pagor-key-ready`/`pagor-evm-key-ready`
         events (only the public address is sent).
      3. A user without a Pagor-held key can paste in an external address
         instead (Paytaca, OKX Wallet, MetaMask, etc) from a new Settings
         card ("Receiving address for Links"), reusing `LinkWallet` (now
         chain-aware) and a new Go-side EVM address validator.
      4. `CreateLink` now requires a signed-in user and a `chain`
         (`bch`/`arc`/`base`), and uses that user's own registered address
         for it. Creating a link with no registered address for that chain
         is refused (409) with a clear message, never a silent fallback to
         an operator address. The old xpub-derivation path (`freshAddress`)
         is gone from `CreateLink`; `internal/chain/hd.go`'s derivation
         helpers are left in place, unused, rather than deleted, since they
         are self-contained and independently tested.
      This also adds Arc/Base support on Links (previously BCH/PUSD only):
      the Links creation form now has a chain selector that drives the
      asset list, and the backend has no BCH-only restriction left.
      **Known gap, left for later, not done in this pass**: the claim page
      (`/l/:id`) for an Arc/Base link shows the address and amount and lets
      the payer copy the address to pay manually from any wallet, but there
      is no in-app signing/broadcast for EVM claims yet (the existing
      in-app sign flow is BCH-only). Building that is a separate, sizeable
      piece of work (EVM wallet connect or Pagor-key signing + broadcast on
      the claim page) and should be scoped on its own before starting.

### Next up (agreed to start now)

- [ ] **Incoming funds visibility.** A recipient's Pagor wallet should
      clearly show funds that landed from a payroll payout, not just the
      sender's side of the history.

### Later (explicitly deferred, in this order)

- [ ] **Multi-user hardening** once real money is moving: load-tested rate
      limiting, and a real security-review pass on the Supabase schema/RLS
      (not a rebuild -- the account/session/store layer already supports
      many users).
- [ ] **Cross-chain / cross-asset bridging on receive**: payer pays with
      whatever they're holding (BCH, PUSD, USDC, USDG...), payee receives
      in whatever they requested on the link, bridged automatically.
      Explicitly a later phase, after Links are fixed (above) and
      send/payroll are solid. Needs real research before committing to an
      approach (liquidity source, who takes slippage/fee risk, which
      bridge/DEX integrations are trustworthy).
- [ ] **Fiat on/off-ramp via bank, bridged privately to crypto**: a payer
      who refuses or can't pay in crypto pays a Pagor Link with a normal
      bank transfer; Pagor privately routes/converts it to whatever the
      payee actually requested, without the payer seeing the payee's
      wallet details. Real motivating case: someone on X asking how to
      get paid by a brand that won't pay in crypto, told to try Grey, then
      asking whether Grey even supports creating a payment link like this.
      Needs a licensed fiat on/off-ramp partner and real compliance
      research (money transmission rules) before any build decision --
      flag clearly if this turns out not to be buildable within Pagor's
      current scope, rather than attempting it half-researched.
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
