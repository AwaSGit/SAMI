"use strict";

module.exports = function registerAdminReadOnly(router, prisma, { asyncRoute, accountFor, sessionFor }) {
  const DAY=86400000;
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
  const clean=(v,max=120)=>typeof v==="string"?v.trim().slice(0,max):"";
  async function guard(req){
    if(!req.user?.id)fail(401,"Connexion requise.");
    const account=await accountFor(req.user.id);
    if(account.role!=="admin")fail(403,"Accès administrateur requis.");
    const session=await sessionFor(req.user.jti);
    if(!account.user_totp?.enabled||!session?.mfa_verified||session.user_id!==account.id||session.revoked_at||!(new Date(session.expires_at)>new Date()))fail(403,"Session administrateur et double authentification requises.");
  }
  function parseDate(v){
    if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))fail(400,"Date invalide.");
    const d=new Date(v+"T00:00:00.000Z");
    if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)fail(400,"Date invalide.");
    return d;
  }
  async function range(q){
    const today=new Date();today.setUTCHours(0,0,0,0);
    const end=new Date(+today+DAY),days=clean(q.days)||"30";
    let from,to,previous=null;
    if(days==="custom"){
      from=parseDate(q.from);to=new Date(+parseDate(q.to)+DAY);
      if(from>=to||to>end||+to-+from>3660*DAY)fail(400,"Période invalide (10 ans maximum, sans date future).");
    }else if(days==="all"){
      const oldest=await Promise.all([
        prisma.users.findFirst({where:{created_at:{not:null}},orderBy:{created_at:"asc"},select:{created_at:true}}),
        prisma.access_logs.findFirst({where:{accessed_at:{not:null}},orderBy:{accessed_at:"asc"},select:{accessed_at:true}}),
        prisma.contact_messages.findFirst({orderBy:{created_at:"asc"},select:{created_at:true}})
      ]);
      const dates=[oldest[0]?.created_at,oldest[1]?.accessed_at,oldest[2]?.created_at].filter(Boolean).map(d=>+new Date(d)).filter(Number.isFinite);
      from=new Date(Math.min(+today,...dates));from.setUTCHours(0,0,0,0);to=end;
    }else{
      if(!["7","30","90","365"].includes(days))fail(400,"Période invalide.");
      to=end;from=new Date(+end-Number(days)*DAY);
    }
    if(days!=="all")previous={from:new Date(+from-(+to-+from)),to:from};
    return {from,to,previous};
  }
  async function metrics({from,to}){
    const window={gte:from,lt:to};
    const values=await Promise.all([
      prisma.users.count({where:{created_at:window}}),
      prisma.access_logs.count({where:{accessed_at:window,outcome:"success"}}),
      prisma.access_logs.count({where:{accessed_at:window,outcome:"denied"}}),
      prisma.contact_messages.count({where:{created_at:window}})
    ]);
    return Object.fromEntries(["registrations","accesses","denied","messagesCreated"].map((k,i)=>[k,values[i]]));
  }
  async function stats(q){
    const r=await range(q);
    const [accounts,patients,professionals,approved,pending,messages,admins,activeSessions,current,previous]=await Promise.all([
      prisma.users.count(),prisma.medical_profiles.count(),prisma.professionals.count(),
      prisma.professionals.count({where:{verification_status:"verified"}}),
      prisma.professionals.count({where:{verification_status:"pending"}}),
      prisma.contact_messages.count({where:{status:"open"}}),
      prisma.users.count({where:{role:"admin"}}),
      prisma.auth_sessions.count({where:{revoked_at:null,expires_at:{gt:new Date()}}}),
      metrics(r),r.previous?metrics(r.previous):null
    ]);
    return {range:{from:r.from,to:r.to},totals:{accounts,patients,professionals,approved,pending,messages,admins,activeSessions},current,previous,database:"Connectée",level:"admin"};
  }
  function page(q){const raw=q.page??"1";if(typeof raw!=="string"||!/^[1-9]\d{0,4}$/.test(raw))fail(400,"Page invalide.");return Number(raw);}
  function csv(res,rows,filename){
    const quote=value=>{let s=String(value??"");if(/^[\s]*[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    res.set("Content-Disposition",`attachment; filename="${filename}"`);
    res.type("text/csv").send("\uFEFF"+rows.map(row=>row.map(quote).join(";")).join("\r\n"));
  }
  const route=(path,fn)=>router.get(path,asyncRoute(async(req,res)=>{await guard(req);return fn(req,res);}));
  route("/admin/overview",async(req,res)=>res.json(await stats(req.query)));
  route("/admin/export",async(req,res)=>{
    if(req.query.format!=="csv")fail(400,"Format disponible : CSV. Pour le PDF, utilisez l’impression du tableau de bord.");
    const s=await stats(req.query);
    const labels={accounts:"Comptes",patients:"Dossiers patients",professionals:"Professionnels",approved:"Professionnels validés",pending:"Demandes en attente",messages:"Messages ouverts",admins:"Administrateurs",activeSessions:"Sessions actives",registrations:"Inscriptions",accesses:"Consultations autorisées",denied:"Accès refusés",messagesCreated:"Messages reçus"};
    return csv(res,[["SAMI","Période UTC",s.range.from.toISOString(),new Date(+s.range.to-1).toISOString()],["Indicateur","Actuel","Précédent"],...Object.entries(s.totals).map(([k,v])=>[labels[k]+" (total actuel)",v,""]),...Object.entries(s.current).map(([k,v])=>[labels[k],v,s.previous?.[k]??""])],"sami-statistiques.csv");
  });
  route("/admin/accounts",async(req,res)=>{
    const p=page(req.query),q=clean(req.query.q),role=clean(req.query.role,30),where={};
    if(role){if(!["user","professional","admin"].includes(role))fail(400,"Rôle invalide.");where.role=role;}
    if(q)where.OR=["first_name","last_name","email"].map(k=>({[k]:{contains:q,mode:"insensitive"}}));
    const [total,rows]=await Promise.all([
      prisma.users.count({where}),
      prisma.users.findMany({where,skip:(p-1)*50,take:50,orderBy:[{created_at:"desc"},{id:"asc"}],select:{id:true,first_name:true,last_name:true,email:true,role:true,created_at:true,professionals:{select:{verification_status:true}}}})
    ]);
    return res.json({page:p,total,rows:rows.map(r=>({id:r.id,first_name:r.first_name,last_name:r.last_name,email:r.email,role:r.role,created_at:r.created_at,status:r.professionals?.verification_status??null}))});
  });
  route("/admin/audit",async(req,res)=>{
    const p=page(req.query),where={},from=clean(req.query.from),to=clean(req.query.to),outcome=clean(req.query.result),q=clean(req.query.q);
    if(from||to){where.accessed_at={};if(from)where.accessed_at.gte=parseDate(from);if(to)where.accessed_at.lt=new Date(+parseDate(to)+DAY);if(from&&to&&where.accessed_at.gte>=where.accessed_at.lt)fail(400,"Période invalide.");}
    if(outcome){if(!["success","denied"].includes(outcome))fail(400,"Résultat invalide.");where.outcome=outcome;}
    if(q)where.professionals={is:{users:{is:{email:{contains:q,mode:"insensitive"}}}}};
    const [total,rows]=await Promise.all([
      prisma.access_logs.count({where}),
      prisma.access_logs.findMany({where,skip:(p-1)*50,take:50,orderBy:[{accessed_at:"desc"},{id:"asc"}],select:{id:true,action:true,outcome:true,accessed_at:true,professionals:{select:{users:{select:{email:true}}}}}})
    ]);
    const mapped=rows.map(r=>({id:r.id,action:r.action==="details"?"Dossier complémentaire":r.action==="scan"?"Consultation d’urgence":"Consultation",actor:r.professionals?.users?.email??"Non renseigné",outcome:r.outcome,accessed_at:r.accessed_at}));
    if(req.query.format==="csv")return csv(res,[["Date UTC","Action","Professionnel","Résultat"],...mapped.map(r=>[r.accessed_at?new Date(r.accessed_at).toISOString():"",r.action,r.actor,r.outcome])],"sami-journal-page-"+p+".csv");
    return res.json({page:p,total,rows:mapped});
  });
  route("/admin/security-summary",async(req,res)=>{
    const now=new Date();
    const [admins,activeSessions,privilegedMfa]=await Promise.all([
      prisma.users.count({where:{role:"admin"}}),
      prisma.auth_sessions.count({where:{revoked_at:null,expires_at:{gt:now}}}),
      prisma.user_totp.count({where:{enabled:true,users:{role:{in:["admin","professional"]}}}})
    ]);
    return res.json({admins,activeSessions,privilegedMfa});
  });
};
