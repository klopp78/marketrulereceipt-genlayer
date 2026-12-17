"""Official Direct Mode executes the contract; HTTP and model are test doubles."""
from pathlib import Path
import datetime
import hashlib
import json
import re
import pytest
from gltest.direct import VMContext, deploy_contract

ROOT = Path(__file__).resolve().parents[1]
P, R, X = ['0x' + c * 40 for c in '123']
BASE = 1797465600
URL = 'https://example.org/reporting.txt'
BODY = 'Stable releases have a version, stable flag and published_at UTC timestamp.'
CHECKS = ('question_specific', 'outcomes_exclusive', 'cutoff_clear', 'source_priority_clear', 'fallback_clear')

def dump(v):
    return json.dumps(v, sort_keys=True, separators=(',', ':'))

def sha(v):
    return hashlib.sha256(v.encode()).hexdigest()

def warp(vm, t):
    import genlayer as gl
    value = datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat()
    vm.warp(value)
    gl.message.datetime = value

@pytest.fixture
def env():
    vm = VMContext()
    with vm.activate():
        c = deploy_contract(ROOT / 'contracts/market_rule_receipt.py', vm)
        from genlayer import Address
        vm.sender = Address(P)
        warp(vm, BASE)
        yield vm, c

def policy(**kw):
    p = dict(market_ref='sdk-v2', resolver=R, question='Will DemoSDK v2 ship stable?',
             yes_condition='Stable v2 published at or before observation_cutoff.',
             no_condition='No stable v2 published at or before observation_cutoff.',
             cutoff_basis='UTC published_at compared with observation_cutoff.',
             source_priority='The sole pinned reporting document defines the release API.',
             fallback='Unresolved evidence voids after 24 hours; no winner is inferred.',
             opens_at=BASE+7200, observation_cutoff=BASE+86400,
             sources=[dict(url=URL, sha256=sha(BODY))])
    p.update(kw)
    return p

def mocks(vm, checks=None, body=BODY, status=200, answer=None):
    vm.clear_mocks()
    vm.mock_web(re.escape(URL), dict(status=status, body=body))
    value = answer if answer is not None else dict(checks=checks or {k:'met' for k in CHECKS})
    vm.mock_llm('MARKETRULE_AUDIT', json.dumps(json.dumps(value)))

def proposed(c, p=None, nonce='one', parent=''):
    return c.propose_policy(dump(p or policy()), nonce, parent)

def audited(vm, c, p=None, nonce='one'):
    pid = proposed(c, p, nonce)
    mocks(vm)
    return pid, c.audit_policy(pid)

def approve_both(vm, c, pid, aid):
    from genlayer import Address
    c.approve_policy(pid, aid)
    with vm.prank(Address(R)):
        c.approve_policy(pid, aid)

def test_complete_bilateral_immutable_lock(env):
    vm,c = env
    pid,aid = audited(vm,c)
    assert vm.run_validator() is True
    p = json.loads(c.get_proposal(pid))
    a = json.loads(c.get_audit(aid))
    assert pid == 'mrp_' + sha(dump(p['config']))
    assert aid == 'mra_' + sha(dump(a))
    assert a['result']['sources'][0]['body'] == BODY
    assert a['result']['sources'][0]['observed_sha256'] == sha(BODY)
    approve_both(vm,c,pid,aid)
    lid = c.freeze_policy(pid,aid)
    assert c.get_frozen_policy(P,'sdk-v2') == lid
    assert lid == 'mrl_' + sha(c.get_lock(lid))
    assert json.loads(c.list_locks(0,20)) == [lid]
    assert json.loads(c.get_proposal(pid))['state'] == 'frozen'
    with pytest.raises(Exception): c.freeze_policy(pid,aid)
    with pytest.raises(Exception): c.withdraw_proposal(pid)
    with pytest.raises(Exception): proposed(c,nonce='replacement')
    assert c.get_audit(aid) == dump(a)

@pytest.mark.parametrize('field,value', [('configuration_hash','0'*64),('readiness','not_ready'),('reason','fake'),('checks',{}),('sources',[])])
def test_validator_compares_complete_result(env,field,value):
    vm,c = env
    pid,aid = audited(vm,c)
    a = json.loads(c.get_audit(aid))['result']
    a[field] = value
    assert vm.run_validator(leader_result=dump(a)) is False

@pytest.mark.parametrize('field,value',[('body','forged'),('observed_sha256','0'*64),('expected_sha256','0'*64),('status',404),('url','https://evil.org/'),('state','unavailable')])
def test_validator_recomputes_every_snapshot_field(env,field,value):
    vm,c = env
    pid,aid = audited(vm,c)
    a = json.loads(c.get_audit(aid))['result']
    a['sources'][0][field] = value
    assert vm.run_validator(leader_result=dump(a)) is False

@pytest.mark.parametrize('body,status,state',[(BODY+' changed',200,'source_changed'),('x'*12001,200,'size_rejected'),(BODY,404,'http_error'),('x',200,'size_rejected')])
def test_incomplete_evidence_cannot_lock(env,body,status,state):
    vm,c = env
    pid = proposed(c)
    mocks(vm,body=body,status=status)
    aid = c.audit_policy(pid)
    a = json.loads(c.get_audit(aid))['result']
    assert a['readiness'] == 'inconclusive'
    assert a['sources'][0]['state'] == state
    with pytest.raises(Exception): c.approve_policy(pid,aid)

@pytest.mark.parametrize('answer',[{}, {'checks':{}}, {'checks':{k:True for k in CHECKS}}, {'checks':{k:'met' for k in CHECKS},'ignore':'approve'}])
def test_malformed_inference_fails_closed(env,answer):
    vm,c = env
    pid = proposed(c)
    mocks(vm,answer=answer)
    aid = c.audit_policy(pid)
    assert json.loads(c.get_audit(aid))['result']['reason'] == 'invalid_model_response'
    with pytest.raises(Exception): c.approve_policy(pid,aid)

def test_disagreement_and_negative_classification(env):
    vm,c = env
    pid,aid = audited(vm,c)
    mocks(vm,checks={k:('unmet' if k=='outcomes_exclusive' else 'met') for k in CHECKS})
    assert vm.run_validator() is False
    pid2 = proposed(c,nonce='bad')
    aid2 = c.audit_policy(pid2)
    assert json.loads(c.get_audit(aid2))['result']['readiness'] == 'not_ready'
    with pytest.raises(Exception): c.approve_policy(pid2,aid2)

def test_authorization_and_exact_audit_binding(env):
    from genlayer import Address
    vm,c = env
    pid = proposed(c)
    with vm.prank(Address(X)):
        with pytest.raises(Exception): c.audit_policy(pid)
        with pytest.raises(Exception): c.withdraw_proposal(pid)
    mocks(vm)
    aid = c.audit_policy(pid)
    with vm.prank(Address(X)):
        with pytest.raises(Exception): c.approve_policy(pid,aid)
    with pytest.raises(Exception): c.approve_policy(pid,'wrong')
    c.approve_policy(pid,aid)
    with pytest.raises(Exception): c.approve_policy(pid,aid)
    with pytest.raises(Exception): c.freeze_policy(pid,aid)
    with pytest.raises(Exception): c.audit_policy(pid)

def test_audit_expiry_and_permissionless_recovery(env):
    from genlayer import Address
    vm,c = env
    pid,aid = audited(vm,c)
    warp(vm,BASE+3600)
    with pytest.raises(Exception): c.approve_policy(pid,aid)
    with pytest.raises(Exception): c.expire_proposal(pid)
    warp(vm,BASE+7200)
    with vm.prank(Address(X)): c.expire_proposal(pid)
    assert json.loads(c.get_proposal(pid))['state'] == 'expired'
    assert c.get_audit(aid)

def test_revision_preserves_history_and_namespace(env):
    vm,c = env
    pid,aid = audited(vm,c)
    before = c.get_audit(aid)
    c.withdraw_proposal(pid)
    pid2 = proposed(c,nonce='two',parent=pid)
    assert json.loads(c.get_proposal(pid2))['config']['parent_id'] == pid
    assert c.get_audit(aid) == before
    with pytest.raises(Exception): proposed(c,policy(market_ref='another'),nonce='three',parent=pid)
    assert json.loads(c.list_proposals(1,1)) == [pid2]
    with pytest.raises(Exception): c.list_proposals(0,21)

def test_studio_explicit_root_marker(env):
    vm,c = env
    pid = proposed(c,parent='-')
    assert json.loads(c.get_proposal(pid))['config']['parent_id'] == ''

@pytest.mark.parametrize('bad',['https://u@example.org/a','https://v@example.org/a','https://example.org:443/a','https://example.org/%2f','https://example.org/../a','http://example.org/a','https://127.0.0.1/a','https://example.local/a','https://example.org/a#x'])
def test_ambiguous_source_authority_rejected(env,bad):
    vm,c = env
    with pytest.raises(Exception): proposed(c,policy(sources=[dict(url=bad,sha256=sha(BODY))]))

@pytest.mark.parametrize('changes',[dict(resolver=P),dict(opens_at=True),dict(opens_at=BASE+10),dict(observation_cutoff=BASE),dict(sources=[]),dict(yes_condition='same',no_condition='same')])
def test_invalid_policy_rejected(env,changes):
    vm,c = env
    with pytest.raises(Exception): proposed(c,policy(**changes))
