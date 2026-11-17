const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {hash}=require('./supabase-stage-chat-package.cjs');
const file='supabase/migrations/202609300004_private_verification_media_metadata.sql',sql=fs.readFileSync(file,'utf8');
test('Candidate is one restrictive SELECT policy with owner and existing admin access',()=>{
  assert.equal((sql.match(/create policy/g)||[]).length,1);assert.match(sql,/as restrictive for select using/);
  assert.match(sql,/bucket is null or bucket <> 'verification-media'/);
  assert.match(sql,/owner_id = \(select auth\.uid\(\)\) or public\.is_admin\(\)/);
  assert.doesNotMatch(sql,/\b(?:update|delete|insert|alter|drop|grant|revoke|function|commit|notify)\b/i);
});
test('Candidate bytes remain those tested in the rollback probe',()=>{
  assert.equal(hash(sql),'12b092353efa999e65b82857e3f027d39db9459e252ef31212d33adbf4e1b196');
});
test('Metadata probe is isolated from completed reference matrix and always rolls back candidate',()=>{
  const source=fs.readFileSync('scripts/a06-stage-content-reference-check.cjs','utf8');
  assert.match(source,/if\(!metadataOnly\)/);assert.match(source,/validateRun\(process\.env,metadataOnly\?args\.slice\(1\):args\)/);
  assert.match(source,/finally \{await db\.query\('rollback'\);result\.metadataCandidate\.rolledBack=true;/);
  assert.doesNotMatch(source,/db\.query\(['"]commit/);
  assert.match(source,/candidateBefore=await active\.readState\(observer\)/);
  assert.match(source,/candidateAfter=await active\.readState\(observer\)/);
});
