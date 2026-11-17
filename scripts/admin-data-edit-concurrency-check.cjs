const assert=require('node:assert/strict');
async function check({test,connect,db,actor,member,target,requestId,count}) {
  const write=(connection,operation,rid,command)=>connection.query('select public.admin_execute_data_edit($1::uuid,$2::text,$3::uuid,$4::jsonb) value',[actor,operation,rid,command===null?null:JSON.stringify(command)]);
  const begin=connection=>connection.query('begin;set local role service_role');
  async function blocked(holder,waiter){
    for(let n=0;n<100;n++){const ids=(await db.query('select pg_blocking_pids($1) ids',[waiter.processID])).rows[0].ids;if(ids.includes(holder.processID))return;await new Promise(resolve=>setTimeout(resolve,20));}
    assert.fail('Expected blocking lock was not observed');
  }
  const commands=[['master',{key:'event_categories',targetId:null,values:{label:'Concurrent fixture'}}],['profile',{key:'location',targetId:member,values:{city:'Concurrent fixture'}}],['content',{key:'event',targetId:target,values:{title:'Concurrent fixture'}}]];
  for(const [operation,command]of commands)for(const scenario of ['same-id','receipt-after-commit','receipt-after-rollback','late-after-receipt','changed-payload'])await test(`${operation}: concurrent ${scenario}`,async()=>{
    const a=await connect(),b=await connect(),rid=requestId();let pending;
    try{
      await begin(a);const first=await write(a,operation,rid,scenario==='late-after-receipt'?null:command);await begin(b);
      const second=scenario.startsWith('receipt-')?null:scenario==='changed-payload'?{...command,values:{...command.values,...(operation==='master'?{label:'Changed'}:operation==='profile'?{city:'Changed'}:{title:'Changed'})}}:command;
      pending=write(b,operation,rid,second).then(value=>({value}),error=>({error}));await blocked(a,b);
      await a.query(scenario==='receipt-after-rollback'?'rollback':'commit');const result=await pending;
      if(scenario==='changed-payload'){assert.equal(result.error?.message,'C03_EDIT_REPLAY_CONFLICT');assert.equal(result.error?.code,'PT409');await b.query('rollback');}
      else{assert.equal(result.error,undefined,result.error?.message);await b.query('commit');assert.equal(result.value.rows[0].value.outcome,['receipt-after-rollback','late-after-receipt'].includes(scenario)?'not_applied':'applied');
        if(!['receipt-after-rollback'].includes(scenario))assert.deepEqual(result.value.rows[0].value,first.rows[0].value);
      }
      const applied=!['receipt-after-rollback','late-after-receipt'].includes(scenario);assert.equal(await count('admin_actions'),applied?1:0);assert.equal(await count('c03_data_edits.receipts'),1);
      if(!applied){await begin(a);const late=await write(a,operation,rid,command);await a.query('commit');assert.equal(late.rows[0].value.outcome,'not_applied');assert.equal(await count('admin_actions'),0);}
    }finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
  });
  for(const [operation,command]of commands)await test(`${operation}: actor permission locked until commit`,async()=>{
    const a=await connect(),b=await connect();let pending;
    try{await begin(a);await write(a,operation,requestId(),command);pending=b.query("update profiles set role='member' where user_id=$1",[actor]).then(value=>({value}),error=>({error}));await blocked(a,b);assert.equal(await count('admin_actions'),0);await a.query('commit');assert.equal((await pending).error,undefined);assert.equal(await count('admin_actions'),1);}
    finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
  });
  for(const [operation,command]of commands)await test(`${operation}: prior role revocation prevents entire write`,async()=>{
    const a=await connect(),b=await connect();let pending;
    try{await a.query('begin');await a.query("update profiles set role='member' where user_id=$1",[actor]);await begin(b);pending=write(b,operation,requestId(),command).then(value=>({value}),error=>({error}));await blocked(a,b);await a.query('commit');assert.equal((await pending).error?.code,'42501');await b.query('rollback');assert.equal(await count('admin_actions'),0);assert.equal(await count('c03_data_edits.receipts'),0);}
    finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
  });
  for(const [operation,command]of commands.filter(([kind])=>kind!=='master'))await test(`${operation}: prior owner suspension prevents edit`,async()=>{
    const a=await connect(),b=await connect();let pending;
    try{await a.query('begin');await a.query("update profiles set status='suspended' where user_id=$1",[member]);await begin(b);pending=write(b,operation,requestId(),command).then(value=>({value}),error=>({error}));await blocked(a,b);await a.query('commit');assert.equal((await pending).error?.message,'C03_EDIT_NOT_EDITABLE');await b.query('rollback');assert.equal(await count('admin_actions'),0);assert.equal(await count('c03_data_edits.receipts'),0);}
    finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
  });
}
module.exports={check};
