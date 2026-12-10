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

### Found this session: Links are not non-custodial -- needs a real fix

- [ ] **Bind Link addresses to the receiving user's own wallet.** Right now
      every BCH Link platform-wide pays into one operator-held address
      (`PAGOR_RECEIVE_ADDRESS`/`PAGOR_TOKEN_ADDRESS`), unrelated to who
      created the link. Whoever holds that address's key receives every
      Link payment on the platform, not the individual Pagor user. Proposed
      fix (not yet built, scoping before starting):
      1. Add an `EvmAddress` field on the user record, parallel to the
         existing `WalletAddress` (BCH) field that already exists but is
         currently unused by link creation.
      2. Auto-register a user's address the moment their browser creates
         or unlocks a Pagor-held key (it's just a public address, safe to
         send), instead of requiring a manual step.
      3. Let a user without a Pagor-held key paste in an external address
         instead (Paytaca, OKX Wallet, MetaMask, etc) -- the existing
         `LinkWallet` endpoint already accepts an arbitrary valid address,
         it just needs a Settings UI entry point and an EVM counterpart.
      4. `CreateLink` takes a chain, and uses that user's own registered
         address for it instead of the operator xpub/fallback. Creating a
         link with no registered address for that chain should be refused,
         not silently fall back to the operator's address.
      This also unblocks Arc/Base support on Links (today Links are
      BCH/PUSD only -- the address-generation code has no EVM path at
      all), since once a link uses the user's own registered address, it
      works the same way regardless of chain.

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
