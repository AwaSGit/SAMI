"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const register=require("../src/admin-readonly");
async function runChecks(register,assert){
  const handlers=new Map(),calls=[];
  const now=new Date();
  const fakeAccount={id:"admin-1",role:"admin",user_totp:{enabled:true}};
  const fakeSession={user_id:"admin-1",mfa_verified:true,revoked_at:null,expires_at:new Date(+now+60000)};
  const models={
    users:{count:async()=>3,findFirst:async()=>({created_at:new Date("2026-01-01")}),findMany:async(args)=>{calls.push(args);return [{id:"p1",first_name:"Test",last_name:"Patient",email:"test@example.test",role:"user",created_at:now,password_hash:"SENSITIVE",medical_profiles:{medical_json:"SENSITIVE"}}];}},
    medical_profiles:{count:async()=>1},
    professionals:{count:async()=>1},
    access_logs:{count:async()=>1,findFirst:async()=>({accessed_at:now}),findMany:async(args)=>{calls.push(args);return [{id:"a1",action:"scan",outcome:"success",accessed_at:now,reason:"SENSITIVE",medical_profile_id:"SENSITIVE",professionals:{users:{email:"=test@example.test"}}}];}},
    contact_messages:{count:async()=>1,findFirst:async()=>({created_at:now})},
    auth_sessions:{count:async()=>1},user_totp:{count:async()=>1}
  };
  let acct=fakeAccount,session=fakeSession;
  register({get:(p,h)=>handlers.set(p,h)},models,{asyncRoute:h=>h,accountFor:async()=>acct,sessionFor:async()=>session});
  assert(handlers.size===5,"five routes");
  async function request(path,query={},user={id:"admin-1",jti:"test"}){
    let out,headers={};
    const res={json:v=>out=v,set:(k,v)=>{headers[k]=v;return res;},type:v=>{headers.type=v;return res;},send:v=>out=v};
    try{await handlers.get(path)({user,query},res);return {status:200,out,headers};}catch(e){return {status:e.status||500,error:e.message};}
  }
  for(const path of handlers.keys()){
    assert((await request(path,{},null)).status===401,"anonymous "+path);
    acct={...fakeAccount,role:"user"};assert((await request(path)).status===403,"patient "+path);
    acct={...fakeAccount,role:"professional"};assert((await request(path)).status===403,"professional "+path);
    acct=fakeAccount;session={...fakeSession,mfa_verified:false};assert((await request(path)).status===403,"MFA "+path);
    session={...fakeSession,user_id:"another"};assert((await request(path)).status===403,"wrong session "+path);
    session={...fakeSession,revoked_at:now};assert((await request(path)).status===403,"revoked "+path);
    session={...fakeSession,expires_at:new Date(+now-1)};assert((await request(path)).status===403,"expired "+path);
    session=fakeSession;
  }
  let stats=await request("/admin/overview",{days:"30"});assert(stats.status===200&&stats.out.totals.accounts===3&&stats.out.previous.registrations===3,"dashboard");
  assert((await request("/admin/overview",{days:"all"})).out.previous===null,"all");
  assert((await request("/admin/overview",{days:"custom",from:"2026-01-01",to:"2026-02-01"})).status===200,"custom");
  assert((await request("/admin/overview",{days:"custom",from:"2026-02-30",to:"2026-03-03"})).status===400,"invalid date");
  assert((await request("/admin/overview",{days:"12"})).status===400,"invalid period");
  const accounts=await request("/admin/accounts",{q:"test",page:"2"});assert(accounts.status===200&&accounts.out.page===2&&!JSON.stringify(accounts.out).includes("SENSITIVE"),"account projection");
  assert(calls[0].skip===50&&calls[0].take===50&&calls[0].select.password_hash===undefined,"pagination and field selection");
  assert((await request("/admin/accounts",{page:"0"})).status===400,"bad page");
  const audit=await request("/admin/audit",{q:"test",result:"success"});assert(audit.status===200&&!JSON.stringify(audit.out).includes("SENSITIVE"),"audit redaction");
  const auditCSV=await request("/admin/audit",{format:"csv"});assert(auditCSV.status===200&&auditCSV.out.includes("'=test@example.test")&&!auditCSV.out.includes("SENSITIVE"),"CSV escaping");
  const csv=await request("/admin/export",{format:"csv"});assert(csv.status===200&&csv.headers.type==="text/csv"&&csv.out.includes("Inscriptions"),"statistics export");
  assert((await request("/admin/security-summary")).out.activeSessions===1,"security");
  return {routes:handlers.size,authorizationChecks:handlers.size*7,otherChecks:12};
}
test("RC3.3A — read-only admin routes: guards, periods, projection, pagination, CSV",async()=>{await runChecks(register,(v,m)=>assert.ok(v,m));});
