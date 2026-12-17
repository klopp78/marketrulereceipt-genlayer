# MarketRuleReceipt

Consensus pre-launch resolution policy audits, with bilateral immutable locking.

Market creators can accidentally launch a binary question with overlapping outcomes, ambiguous dates, unspecified reporting priority or no recovery when evidence disappears. This reusable Intelligent Contract lets an issuer and a named resolver inspect a validator-audited configuration and explicitly approve the same receipt before opening. A successful lock prevents a second policy from being frozen for that issuer's market reference in this contract.

## Scope And Trust

This is a semantic readiness audit, not a formal proof of logical consistency. It does not resolve an event, authorize wagers, move money, authenticate publishers, or integrate with Melee. Its registry binds only participating accounts and this contract's namespace; an external market must explicitly enforce the returned lock to rely on it. No such external integration is claimed.

The idea follows GenLayer's [Melee resolver announcement](https://x.com/GenLayer/status/2133231547071229963). The announcement describes upcoming functionality; this repository is an independent pre-launch component, not an affiliated product.

## State And Consensus

1. `propose_policy(policy_json, nonce, parent_id)` commits every policy field, both parties, chain, contract, nonce, revision parent and full reporting-document SHA-256 pins in canonical JSON. The resolver must differ from the issuer. Opening is 2 minutes to 30 days ahead; observation cutoff follows it by at most a year.
2. Either named party calls `audit_policy(proposal_id)`. Leader and validators independently retrieve every complete UTF-8 document (12–12,000 bytes, HTTP 200) and compare its full-body commitment. Missing, changed, inaccessible or oversized documents cannot approve a policy. Nothing is silently truncated.
3. Within explicit nondeterministic consensus, each node assesses five categorical checks: question specificity, outcome exclusivity, cutoff basis, source priority and bounded fallback. Validators compare the complete configuration hash, snapshot bodies/hashes/statuses, checks, reason and derived readiness. Invalid schemas fail closed. Exact categorical agreement intentionally favors refusal over incompatible approvals.
4. Both named parties call `approve_policy(proposal_id, audit_id)` for the exact ready audit, within one hour and before opening. A sponsor may then call `freeze_policy`; it cannot substitute consent. Only one lock can occupy an issuer/reference namespace.
5. Unlocked proposals may be withdrawn by the issuer or expired by anyone after opening. Revision uses a new proposal with a matching issuer/reference/resolver parent; original policies and audits remain available. An expired audit requires a fresh revision, never an overwrite.

All writes are nonpayable. No deposits can become locked. Source URLs are parsed with the standard URL parser; user information, ports, encoded/ambiguous authorities, query strings, fragments, IP-looking and local hostnames are rejected. This is not DNS ownership or publisher authentication: documents are explicitly party-approved reporting specifications. No independent-domain claim is made. A pinned document proves observed bytes, not the truth of its author. Prompt injection is treated as untrusted data; model interpretation remains a disclosed limitation.

## Reproduce

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements-test.txt
GENVM_VERSION=v0.6.0-rc19 pytest tests -q
genvm-lint lint contracts/market_rule_receipt.py
npm ci
```

The 40 official GenLayer Direct Mode tests execute contract behavior with deterministic HTTP/model doubles, not real consensus evidence. They cover complete lifecycle, all consequential validator fields, malformed results, changed/oversized/failed sources, unauthorized callers, stale audits, immutable history, namespace replay, URL authorities, pagination and malformed dates. Mocked results do not establish how live models will classify a policy. Full SDK semantic validation is separate from AST linting and may require the pinned SDK runner artifact.

## Studio Workflow

Use the exact `contracts/market_rule_receipt.py` in Studio, normal full consensus, chain 61999. Deploy with no constructor arguments. Prepare a JSON object containing exactly:

`market_ref`, `resolver`, `question`, `yes_condition`, `no_condition`, `cutoff_basis`, `source_priority`, `fallback`, `opens_at`, `observation_cutoff`, `sources`.

For the first proposal, use `parent_id` equal to `-` in Studio (canonicalized to the empty root); later revisions use their actual parent ID. `sources` is one to three `{ "url": "https://…", "sha256": "<lowercase full-body digest>" }` objects. Text fields are nonempty and bounded; dates are UTC integer Unix seconds. For a reproducible controlled example, pin the repository's `examples/reporting-policy.txt` using a commit-specific raw URL. It is explicitly fictional reporting documentation, not a claim about an actual release.

Record the returned proposal ID, audit ID and lock ID from finalized successful executions. Confirm `get_proposal`, `get_audit`, `get_lock` and `get_frozen_policy(issuer, market_ref)` against those exact identifiers. Historical discovery uses `list_proposals(offset, limit)` and `list_locks(offset, limit)`, at most 20 per page. A finalized failed transaction is not success.

## Verified Controlled Deployment

Studionet, chain 61999: [0xA311d761A8b5451cC3d73eCB4e21cB008F7F1047](https://explorer-studio.genlayer.com/address/0xA311d761A8b5451cC3d73eCB4e21cB008F7F1047).

`deployments/deployment.json` identifies the exact deployment, proposal, audit, lock and six transactions. `deployments/live-proof.json` records public readback: source match, finalized accepted execution, five met checks, matching full-document commitments, both named approvals and `frozen` state. Run `npm run verify:live` to repeat read-only verification; it neither signs nor submits anything. The example is controlled by two Studio test accounts, not independent customer adoption.

The initial empty registry at `0x58383DD53B593029FA8ED7828E918eDA4514B9E5` was superseded to support an explicit root marker in Studio. It is not the reviewed deployment. Test fees only; no deposits, wagers or transfers occurred.
