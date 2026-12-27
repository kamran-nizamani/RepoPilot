import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operatorConfigured,requireOperator} from '../app/api/operator-access/guard.ts';

const secret='a1'.repeat(32);
const req=(value)=>new Request('http://localhost/api/propose',{headers:value===undefined?{}:{Authorization:value}});
test('privileged access fails closed without a valid separate token',async()=>{
  for(const config of [undefined,'','x','a'.repeat(63),'z'.repeat(64),secret+' ',secret+'\n']){
    assert.equal(operatorConfigured(config),false);
    const denied=requireOperator(req('Bearer '+secret),config);
    assert.equal(denied.status,503);
    assert.equal(denied.headers.get('cache-control'),'no-store');
    assert.ok(!(await denied.text()).includes(secret));
  }
});
test('only a matching bearer token is accepted; malformed or wrong credentials fail',async()=>{
  for(const credential of [undefined,secret,'Basic '+secret,'Bearer '+'b2'.repeat(32),'Bearer '+secret+', Bearer '+secret,'Bearer '+secret.slice(1),'Bearer  '+secret]){
    const denied=requireOperator(req(credential),secret);
    assert.equal(denied.status,401);
    assert.equal(denied.headers.get('www-authenticate'),'Bearer');
    assert.equal(denied.headers.get('cache-control'),'no-store');
    assert.ok(!(await denied.text()).includes(secret));
  }
  assert.equal(requireOperator(req('Bearer '+secret),secret),null);
  assert.equal(requireOperator(req('bearer '+secret.toUpperCase()),secret),null);
});
