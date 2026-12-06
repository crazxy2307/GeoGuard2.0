// Loopback-only synthetic API for production-worker browser tests. Never connects to MongoDB or providers.
import http from 'node:http';
let state;
const reset=()=>state={online:true,submissions:0,deleted:false,failSos:false,failVote:false};reset();
const incident=()=>({id:'fixture-hazard',title:'Test fallen tree',severity:4,category:'hazard',lat:.001,lng:.001,isVerified:false,isActive:true,activeUntil:new Date(Date.now()+3600000).toISOString(),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');let raw='';for await(const chunk of req)raw+=chunk;
 const json=(body,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
 let body={};try{body=raw?JSON.parse(raw):{};}catch{return json({error:'Invalid fixture JSON'},400);}
 if(url.pathname==='/control') {if(req.method==='POST'){if(body.reset)reset();Object.assign(state,body);}return json(state);}
 if(url.pathname==='/health')return json({status:'fixture'});
 if(!state.online) return json({error:'Fixture connection unavailable'},503);
 if(url.pathname==='/api/auth/me')return json({user:{id:'user-a',name:'Test author'}});
 if(url.pathname==='/api/incidents/sync')return json({changes:state.deleted?[]:[incident()],reset:true,hasMore:false,cursor:state.deleted?'fixture-deletion':'fixture-cursor'});
 if(url.pathname==='/api/incidents'&&req.method==='POST'){state.submissions++;return json({incident:{...body,id:'server-report'}});}
 if(url.pathname==='/api/incidents/fixture-hazard')return json({incident:{...incident(),description:'Full incident details loaded from the existing API',mediaMeta:[]}});
 if(url.pathname.endsWith('/comments'))return json({comments:[],pagination:{page:1,total:0,totalPages:0}});
 if(url.pathname.endsWith('/vote')&&state.failVote)return json({error:'Mock vote rejected'},503);
 if(url.pathname==='/api/users/sos'&&state.failSos)return json({error:'Mock provider unavailable. No delivery confirmation.'},503);
 if(url.pathname.includes('prediction'))return json({zone_risk:null,factors:[]});
 if(url.pathname==='/api/journeys')return json({journeys:[]});
 if(url.pathname.startsWith('/socket.io'))return json({error:'Fixture socket intentionally unavailable'},503);
 return json({});
});
server.listen(Number(process.env.GEOGUARD_FIXTURE_PORT || 5077),'127.0.0.1');
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
