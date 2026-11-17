const assert=require('node:assert/strict');
const {ordinary}=require('../a06-stage-rsvp-capacity-check.cjs');
const TABLES={post_reactions:'post_id',post_comment_reactions:'comment_id',story_reactions:'story_id',answer_reactions:'answer_id',beta_synthetic_activity_interactions:'activity_id',beta_synthetic_post_comment_reactions:'comment_id'};
const supportsSelection=t=>['post_reactions','beta_synthetic_activity_interactions'].includes(t.table);
const requiresContention=(t,mode)=>!['different-users','insert-remove-overlap'].includes(mode)
  && !(t.table==='beta_synthetic_post_comment_reactions'&&['replace','replace-remove'].includes(mode));
function statement(target,user,enabled,reaction='like'){
  assert.ok(Object.hasOwn(TABLES,target.table));assert.equal(target.column,TABLES[target.table]);
  for(const id of [target.id,user])assert.match(id,/^[0-9a-f-]{36}$/i);
  assert.equal(typeof enabled,'boolean');assert.ok(['like','love'].includes(reaction));
  if(target.table==='beta_synthetic_activity_interactions')return {text:"select public.set_beta_synthetic_activity_interaction($1,'like',$2,$3) as receipt",values:[target.id,enabled,reaction]};
  if(target.table==='beta_synthetic_post_comment_reactions')return {text:'select public.set_beta_synthetic_post_comment_reaction($1,$2,$3) as receipt',values:[target.parent,target.id,enabled]};
  return enabled?{text:`insert into public.${target.table}(${target.column},user_id,reaction) values($1,$2,$3) on conflict(${target.column},user_id) do update set reaction=excluded.reaction returning reaction`,values:[target.id,user,reaction]}:
    {text:`delete from public.${target.table} where ${target.column}=$1 and user_id=$2 returning reaction`,values:[target.id,user]};
}
async function rows(db,t){assert.ok(Object.hasOwn(TABLES,t.table));assert.equal(t.column,TABLES[t.table]);return (await db.query(`select user_id,reaction from public.${t.table} where ${t.column}=$1${t.table==='beta_synthetic_activity_interactions'?" and interaction_type='like'":''} order by user_id`,[t.id])).rows;}
async function race({options,observer,target,first,second,mode,check}){
  const {Client}=require('pg'),a=new Client(options),b=new Client(options);let pending,settled=false,reply;
  const same=mode!=='different-users',remove=mode==='replace-remove',rollback=mode==='duplicate-rollback',absentRemove=mode==='insert-remove-overlap';
  const label=target.name+'/'+mode;
  try{
    await a.connect();await b.connect();const pidA=await ordinary(a,first),pidB=await ordinary(b,same?first:second);
    check(label+': independent authenticated member sessions',pidA!==pidB);
    const firstReply=await a.query(statement(target,first,true,'like'));
    pending=b.query(statement(target,same?first:second,!remove&&!absentRemove,mode==='replace'&&supportsSelection(target)?'love':'like')).then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});
    let waiting=false;
    for(let i=0;i<40;i++){
      const blockers=(await observer.query('select pg_blocking_pids($1) as blockers',[pidB])).rows[0].blockers;
      if(blockers.includes(pidA)){waiting=true;break;}if(settled)break;await new Promise(resolve=>setTimeout(resolve,25));
    }
    if(settled){reply=await pending;assert.ifError(reply.error);}
    if(requiresContention(target,mode))check(label+': actual lock contention observed',waiting);
    else check(label+': concurrent request observed before first commit',waiting||settled);
    // A delete cannot see a new uncommitted insert. These overlapping calls may
    // linearize delete-before-insert; a subsequent settled delete must win.
    await a.query(rollback?'rollback':'commit');reply=await pending;assert.ifError(reply.error);await b.query('commit');
    const actual=await rows(observer,target);
    const expectedCount=mode==='different-users'?2:remove?0:absentRemove?(waiting?0:1):1;
    check(label+': final unique row count',actual.length===expectedCount&&new Set(actual.map(r=>r.user_id)).size===actual.length);
    if(actual.length&&same&&!absentRemove)check(label+': final actor and selected value',actual[0].user_id===first&&actual[0].reaction===(mode==='replace'&&supportsSelection(target)?'love':'like'));
    return {target:target.name,mode,waiting,firstReceipt:firstReply.rows,secondReceipt:reply.value.rows,finalRows:actual};
  }finally{
    await a.query('rollback').catch(()=>undefined);if(pending)await pending;await b.query('rollback').catch(()=>undefined);await a.end();await b.end();
  }
}
module.exports={TABLES,statement,rows,race,supportsSelection,requiresContention};
