import 'server-only';
import {analyticsSchemas,analyticsQueries,analyticsPath,analyticsIdentity} from './admin-analytics-contract.mjs';
import {businessInputs,businessSchemas,businessPath,businessIdentity} from './admin-business-contract.mjs';
import {z} from 'zod';
import {contentSchemas,contentInput,contentStructureInput,contentPriceInput,importInput} from './admin-content-contract.mjs';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const session=z.object({admin:z.object({id:z.number().int().positive().safe(),username:z.string().min(3).max(64)}).strict(),csrfToken:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/)}).strict();
const loginSchema=z.object({username:z.string().min(3).max(64),password:z.string().min(1).max(256)}).strict();
const count=z.number().int().nonnegative().safe();
const overview=z.object({learnersTotal:count,uniquePhoneUsers:count,webOnlyPhoneUsers:count,coursesTotal:count,sectionsTotal:count,lessonsTotal:count}).strict();
const nullable=z.string().max(1024).nullable();
const timestamp=z.string().datetime({offset:true});
const manualOrderId=/^manual:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const paymentOrderId=z.string().min(1).max(43).refine(value=>value.length<=40||manualOrderId.test(value));
const learner=z.object({telegramUserId:z.string().regex(/^-?\d{1,20}$/),username:nullable,firstName:nullable,lastName:nullable,languageCode:nullable,createdAt:timestamp,lastSeenAt:timestamp,startedLessons:count.optional(),completedLessons:count.optional(),watchedPercent:z.number().min(0).max(100).optional(),contacted:z.boolean().optional(),catalogAccess:z.boolean().optional(),catalogExpiresAt:timestamp.nullable().optional(),botStartedAt:timestamp.nullable().optional(),miniAppOpenedAt:timestamp.nullable().optional()}).strict();
const directory=z.object({items:z.array(learner).max(100),total:count,limit:z.number().int().min(1).max(100),offset:z.number().int().min(0).max(1000000),hasMore:z.boolean()}).strict();
const ratingItem=z.object({rank:count,rankPool:count,learner,startedLessons:count,completedLessons:count,completionRate:z.number().min(0).max(100).nullable()}).strict();
const ratings=z.object({items:z.array(ratingItem).max(100),total:count,limit:z.number().int().min(1).max(100),offset:z.number().int().min(0).max(1000000),hasMore:z.boolean(),summary:z.object({ranked:count,topCompleted:count,averageProgress:z.number().min(0).max(100).nullable()}).strict()}).strict();
const appOrder=z.object({id:paymentOrderId,learnerId:z.string().regex(/^-?\d{1,19}$/),sectionId:z.string().max(120).nullable(),amountTiyin:z.string().regex(/^[1-9]\d{0,18}$/),currency:z.string().length(3),gateway:z.literal('WLCM'),method:z.string().max(32),status:z.string().max(20),createdAt:timestamp,paidAt:timestamp.nullable(),cancelledAt:timestamp.nullable(),externalId:z.string().max(120),gatewayOrderId:z.string().max(100).nullable(),gatewayPaymentId:z.string().max(100).nullable(),source:z.literal('app').optional(),includedInSales:z.boolean().nullable().optional(),recordedInCrm:z.boolean().optional(),canDelete:z.boolean().optional(),manualTransactionId:z.string().uuid().nullable().optional(),manualTransactionVersion:z.number().int().min(1).nullable().optional(),receiptAvailable:z.boolean().optional(),canEdit:z.boolean().optional(),providerName:z.string().max(64).nullable().optional(),feeBps:z.number().int().min(0).max(9999).optional(),feeTiyin:z.string().regex(/^\d{1,19}$/).optional(),grossTiyin:z.string().regex(/^[1-9]\d{0,18}$/).optional(),withdrawalId:z.string().uuid().nullable().optional(),withdrawalVersion:z.number().int().min(1).nullable().optional(),netTiyin:z.string().regex(/^\d{1,19}$/).optional(),withdrawableAmount:z.number().int().min(0).max(1000000000000).optional()}).strip();
// Only a CRM-discriminated row can have no learner; never relax app identity.
const order=z.union([appOrder,appOrder.extend({learnerId:appOrder.shape.learnerId.nullable(),customerName:z.string().trim().min(1).max(160).nullable().optional(),gateway:z.literal('CRM'),externalId:appOrder.shape.externalId.nullable(),source:z.literal('crm'),matchState:z.enum(['matched','unmatched','ignored']).optional()}).strip()]).superRefine((value,ctx)=>{
 const hasManualIdentity=manualOrderId.test(value.id);
 const hasManualMetadata=value.manualTransactionId!=null||value.manualTransactionVersion!=null||value.receiptAvailable===true;
 if(!hasManualIdentity&&!hasManualMetadata)return;
 const complete=hasManualIdentity&&value.gateway==='CRM'&&value.source==='crm'&&value.canDelete!==undefined&&value.manualTransactionId!=null&&value.manualTransactionVersion!=null&&value.id===`manual:${value.manualTransactionId}`;
 if(!complete)ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid manual transaction metadata.'});
});
const notification=z.object({id:z.string().min(1).max(36),learnerId:z.string().regex(/^-?\d{1,19}$/),kind:z.string().max(40),title:z.string().max(180),body:z.string().max(500),actionPath:z.string().max(500).nullable(),createdAt:timestamp,readAt:timestamp.nullable()}).strict();
const notifications=directory.extend({items:z.array(notification).max(100)});
const payments=directory.extend({items:z.array(order).max(100)}).strip();
const learnerPayments=z.object({items:z.array(z.object({learnerId:z.string().regex(/^-?\d{1,19}$/),paymentsCount:count,paidTotalTiyin:z.string().regex(/^\d{1,30}$/),lastPaidAt:timestamp.nullable(),learner:learner.optional()}).strict()).max(25)}).strict();
const payment=z.object({order,entitlement:z.object({source:z.string().max(40),grantedAt:timestamp,expiresAt:timestamp.nullable(),revokedAt:timestamp.nullable(),matchesPayment:z.boolean()}).strict().nullable()}).strict();
const withdrawal=z.object({id:z.string().uuid(),entryType:z.literal('withdrawal'),amount:z.number().int().positive().max(1000000000000),signedAmount:z.number().int().negative(),note:z.string().max(255).nullable(),actor:z.string().max(64),version:z.number().int().min(1).safe(),createdAt:timestamp,sourceTransactionId:z.string().max(80).nullable().optional()}).strict();
const withdrawals=z.object({items:z.array(withdrawal).max(100),total:count,limit:z.number().int().min(1).max(100),offset:z.number().int().min(0).max(1000000),hasMore:z.boolean(),withdrawnTotal:z.string().regex(/^\d{1,30}$/)}).strict();
const withdrawalInput=z.object({amount:z.number().int().positive().max(1000000000000),note:z.string().max(255).nullable().optional(),requestId:z.string().uuid(),sourceTransactionId:z.string().max(80).nullable().optional()}).strict().transform(value=>({amount:value.amount,note:(value.note??'').trim()||null,requestId:value.requestId,...(value.sourceTransactionId?{sourceTransactionId:value.sourceTransactionId}:{})}));
const note=z.object({id:z.string().uuid(),learnerId:z.string().regex(/^-?\d{1,19}$/),actor:z.string().max(64),note:z.string().min(1).max(2000),createdAt:timestamp}).strict();
const notes=directory.extend({items:z.array(note).max(100)});
const noteInput=z.object({learnerId:z.string().regex(/^-?\d{1,19}$/).refine(v=>BigInt(v)>=-(2n**63n)&&BigInt(v)<2n**63n),note:z.string().min(1).max(2000).refine(v=>v.trim().length>0),requestId:z.string().uuid()}).strict();
const report=z.object({csv:z.string().max(1048576),resource:z.enum(['learners','payments','notifications']),scope:z.literal('current-page'),rowCount:count,total:count,limit:z.number().int().min(1).max(100),offset:count}).strict();
const contactMark=z.object({learnerId:z.string().regex(/^-?\d{1,19}$/),contacted:z.boolean()}).strict();
const contactMarkInput=z.object({learnerId:z.string().regex(/^-?\d{1,19}$/).refine(v=>BigInt(v)>=-(2n**63n)&&BigInt(v)<2n**63n),contacted:z.boolean()}).strict();
const sortKeys={learners:['telegramUserId','botStartedAt','lastSeenAt','username'],payments:['createdAt','amountTiyin','status'],notifications:['createdAt','kind']};
const derivedLearnerSorts=['name','progress','status','payments','total'];
const learnerDirectorySorts=[...sortKeys.learners,...derivedLearnerSorts];
const errors={409:['admin_conflict','Record changed or request identifier reused. Review and retry.'],404:['admin_not_found','Record not found.'],401:['admin_unauthorized','Sign in required or credentials invalid.'],403:['admin_csrf','Request rejected.'],422:['admin_validation','Invalid request.'],429:['admin_rate_limited','Too many attempts. Wait five minutes.']};
const methods={...Object.fromEntries(Object.keys(analyticsSchemas).map(k=>[k,'GET'])),'business-permissions':'GET','business-state':'GET','business-cases':'GET','business-revoke':'POST','business-grant':'POST','business-delete-transaction':'POST','business-delete-withdrawal':'POST','business-edit-withdrawal':'POST','business-delete-ledger':'POST','business-edit-ledger':'POST','business-close':'POST','business-intervention':'POST','contact-marks':'POST',login:'POST',session:'GET',logout:'POST',overview:'GET',learners:'GET',ratings:'GET','learner-payments':'GET',payments:'GET',payment:'GET',withdrawals:'GET,POST',notes:'GET,POST',notifications:'GET',notification:'GET',export:'GET','content-catalog':'GET','content-tree':'GET','content-lessons':'GET','content-lesson':'GET','content-price':'GET,POST','content-write':'POST','content-structure-write':'POST','content-import-review':'POST'};
function validConfig(config){try{const api=new URL(config.api),origin=new URL(config.origin);return ['http:','https:'].includes(api.protocol)&&api.origin===config.api&&origin.protocol==='https:'&&origin.origin===config.origin;}catch{return false;}}
export function adminCookie(raw){
 if(!raw||raw.length>8192)return null;
 const found=raw.split(';').map(s=>s.trim()).filter(s=>s.startsWith('__Host-leap_admin='));
 return found.length===1&&/^__Host-leap_admin=[A-Za-z0-9_-]{43}$/.test(found[0])?found[0]:null;
}
function failure(status,code,message){return Response.json({error:{code,message}},{status,headers});}
async function bounded(body,max){
 if(!body)return '';
 const reader=body.getReader();let size=0;const chunks=[];
 let timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),8000);});
 try{while(true){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;size+=value.byteLength;if(size>max)throw new Error('size');chunks.push(value);}return Buffer.concat(chunks).toString('utf8');}
 finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}
function safeCookie(raw,logout=false){
 if(!raw||raw.length>1024)return false;
 const parts=raw.split(';').map(s=>s.trim());
 if(!(logout?/^__Host-leap_admin=(?:""|)$/:/^__Host-leap_admin=[A-Za-z0-9_-]{43}$/).test(parts[0]))return false;
 const attrs=parts.slice(1).map(s=>s.toLowerCase());
 const required=['httponly','secure','path=/','samesite=strict',logout?'max-age=0':'max-age=31536000'];
 return required.every(s=>attrs.includes(s))&&new Set(attrs).size===attrs.length&&(logout?attrs.length===6&&attrs.some(s=>/^expires=\w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} gmt$/.test(s)):attrs.length===5);
}
function learnerDirectoryName(item){return [item.firstName,item.lastName].filter(Boolean).join(' ')||item.username||item.telegramUserId;}
function learnerDirectoryProgress(item){
 if(typeof item.watchedPercent==='number')return Math.max(0,Math.min(100,item.watchedPercent));
 const started=item.startedLessons??0;
 return started?Math.round(100*(item.completedLessons??0)/started):0;
}
function learnerDirectoryStatusRank(item){const progress=learnerDirectoryProgress(item);return progress>=70?2:progress>=30?1:0;}
function compareLearnerDirectoryIds(left,right){const a=BigInt(left.telegramUserId),b=BigInt(right.telegramUserId);return a<b?-1:a>b?1:0;}
async function fetchAllLearnerProfiles(fetcher,config,outgoing,controller,filterQuery){
 const profiles=[];const seen=new Set();let pageOffset=0;
 while(true){
  const pageQuery=new URLSearchParams(filterQuery);
  pageQuery.set('limit','100');pageQuery.set('offset',String(pageOffset));
  pageQuery.set('sort','telegramUserId');pageQuery.set('direction','asc');
  const upstream=await fetcher(config.api+'/api/v1/admin/learners?'+pageQuery,{method:'GET',headers:outgoing,redirect:'error',cache:'no-store',signal:controller.signal});
  if(upstream.status!==200||!upstream.headers.get('content-type')?.startsWith('application/json'))throw new Error('upstream');
  const page=directory.parse(JSON.parse(await bounded(upstream.body,262144)));
  if(page.limit!==100||page.offset!==pageOffset||page.items.length>100)throw new Error('upstream page');
  for(const item of page.items){
   if(seen.has(item.telegramUserId))throw new Error('upstream identity');
   seen.add(item.telegramUserId);profiles.push(item);
  }
  if(!page.hasMore)break;
  if(page.items.length===0||profiles.length>5000)throw new Error('upstream page');
  pageOffset+=page.items.length;
 }
 return profiles;
}
async function summarizePayments(fetcher,config,outgoing,controller,learnerIds,options={}){
 const includeProfiles=options.includeProfiles===true;
 const common=new URLSearchParams({limit:'100',status:'paid',dateField:'paidAt',sort:'createdAt',direction:'desc'});
 if(options.start)common.set('start',options.start);
 if(options.end)common.set('end',options.end);
 const items=[];
 for(let index=0;index<learnerIds.length;index+=5){
  const batch=learnerIds.slice(index,index+5);
  const summaries=await Promise.all(batch.map(async learnerId=>{
   const profilePromise=includeProfiles?(async()=>{
    const profileQuery=new URLSearchParams({limit:'1',offset:'0',learnerId});
    const upstream=await fetcher(config.api+'/api/v1/admin/learners?'+profileQuery,{method:'GET',headers:outgoing,redirect:'error',cache:'no-store',signal:controller.signal});
    if(upstream.status!==200||!upstream.headers.get('content-type')?.startsWith('application/json'))throw new Error('upstream');
    const page=directory.parse(JSON.parse(await bounded(upstream.body,262144)));
    if(page.limit!==1||page.offset!==0||page.items.length>1||page.items.some(item=>item.telegramUserId!==learnerId))throw new Error('upstream identity');
    return page.items[0];
   })():null;
   let offset=0,total=0,totalTiyin=0n,lastPaidAt=null;
   while(true){
    const pageQuery=new URLSearchParams(common);pageQuery.set('learnerId',learnerId);pageQuery.set('offset',String(offset));
    const upstream=await fetcher(config.api+'/api/v1/admin/payments?'+pageQuery,{method:'GET',headers:outgoing,redirect:'error',cache:'no-store',signal:controller.signal});
    if(upstream.status!==200||!upstream.headers.get('content-type')?.startsWith('application/json'))throw new Error('upstream');
    const page=payments.parse(JSON.parse(await bounded(upstream.body,262144)));
    if(page.items.some(item=>item.learnerId!==learnerId)||page.limit!==100||page.offset!==offset||page.items.length>100)throw new Error('upstream identity');
    for(const item of page.items){
     // Legacy APIs omit eligibility (or return null): retain their paid-row
     // behavior, but explicit canonical exclusions never count as sales.
     if(item.includedInSales===false)continue;
     total+=1;totalTiyin+=BigInt(item.amountTiyin);
     if(item.paidAt!==null&&(lastPaidAt===null||Date.parse(item.paidAt)>Date.parse(lastPaidAt)))lastPaidAt=item.paidAt;
    }
    if(!page.hasMore)break;
    if(page.items.length===0)throw new Error('upstream page');
    offset+=page.items.length;
   }
   const profile=profilePromise?await profilePromise:null;
   return {learnerId,paymentsCount:total,paidTotalTiyin:String(totalTiyin),lastPaidAt,...(profile?{learner:profile}:{})};
  }));
  items.push(...summaries);
 }
 return items;
}
export async function proxyAdmin(request,action,config,fetcher=fetch){
 if(!validConfig(config))return failure(503,'admin_configuration','Administrator service unavailable.');
 if(!Object.hasOwn(methods,action))return failure(404,'admin_not_found','Not found.');
 if(!methods[action].split(',').includes(request.method))return failure(405,'admin_method','Method not allowed.');
 const cookie=adminCookie(request.headers.get('cookie'));
 if(action!=='login'&&!cookie)return failure(401,'admin_unauthorized','Sign in required.');
 const outgoing=new Headers();if(cookie)outgoing.set('Cookie',cookie);
 const origin=request.headers.get('origin');
 if(origin!==null&&origin!==config.origin)return failure(403,'admin_csrf','Request rejected.');
 if(request.method==='POST'){
  const csrf=request.headers.get('x-admin-csrf');
  if(origin!==config.origin||!(action==='login'?csrf==='login':/^[A-Za-z0-9_-]{1,256}$/.test(csrf||'')))return failure(403,'admin_csrf','Request rejected.');
  outgoing.set('Origin',origin);outgoing.set('X-Admin-CSRF',csrf);
 }
 const query=new URL(request.url).searchParams;
 const resource=action==='export'?query.get('resource'):action;
 if(action==='export'&&!Object.hasOwn(sortKeys,resource??''))return failure(422,'admin_validation','Invalid report resource.');
 if(query.get('start')&&query.get('end')&&query.get('start')>query.get('end'))return failure(422,'admin_validation','Invalid date range.');
 for(const [key,value] of query){
  const allowed=action==='learner-payments'?['learnerIds','includeProfiles','start','end']:analyticsQueries[action]??(action==='business-state'?['learnerId']:action==='business-cases'?['limit','offset']:action==='content-catalog'||action==='content-tree'?['limit','offset']:action==='content-lessons'?['unitId','limit','offset']:action==='content-lesson'?['lessonId']:action==='export'?['resource','limit','offset','start','end','sort','direction',...(resource==='learners'?['username','audience']:resource==='payments'?['status','method','learnerId','dateField','currency']:['kind','learnerId','read'])]:action==='notifications'?['limit','offset','learnerId','kind','read','start','end','sort','direction']:action==='notification'?['notificationId']:action==='learners'?['limit','offset','username','learnerId','start','end','sort','direction','audience']:action==='ratings'?['limit','offset','username']:action==='payments'?['limit','offset','status','method','learnerId','start','end','sort','direction','dateField','currency']:action==='payment'?['orderId']:action==='withdrawals'?['limit','offset','start','end']:action==='notes'&&request.method==='GET'?['learnerId','limit','offset']:[]);
  if(!allowed.includes(key)||query.getAll(key).length!==1)return failure(422,'admin_validation','Invalid query.');
  const valid=key==='learnerIds'?/^-?\d{1,19}(?:,-?\d{1,19}){0,24}$/.test(value):key==='includeProfiles'?['0','1'].includes(value):key==='allTime'?value==='1':key==='audience'?['all','active','access','attention','watched'].includes(value):key==='activityStatus'?['completed','unfinished'].includes(value):key==='dateField'?['createdAt','paidAt'].includes(value):key==='currency'?value==='UZS':key==='cohort'?['all','new','returning'].includes(value):['unitId','lessonId'].includes(key)?value.length>=1&&value.length<=120:['start','end','day'].includes(key)?/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value:key==='resource'?Object.hasOwn(sortKeys,value):key==='sort'?(action==='learners'?learnerDirectorySorts:sortKeys[resource]??[]).includes(value):key==='direction'?['asc','desc'].includes(value):key==='kind'?value.length>=1&&value.length<=40:key==='read'?['all','read','unread'].includes(value):key==='notificationId'?value.length>=1&&value.length<=36:key==='username'?value.length>=1&&value.length<=64:key==='orderId'?(value.length>=1&&value.length<=40)||manualOrderId.test(value):key==='status'?['pending','paid','cancelled'].includes(value):key==='method'?['unknown','payme','card_transfer','hamkorbank_transfer','click','uzum','paylov','paylater','tribute','crm','other'].includes(value):key==='learnerId'?/^-?\d{1,19}$/.test(value)&&BigInt(value)>=-(2n**63n)&&BigInt(value)<2n**63n:/^\d{1,7}$/.test(value)&&Number(value)>=(key==='limit'?1:0)&&Number(value)<=(key==='limit'?100:1000000);
  if(!valid)return failure(422,'admin_validation','Invalid query.');
 }
 if(['business-state','analytics-learner'].includes(action)&&!query.has('learnerId'))return failure(422,'admin_validation','Learner identifier required.');
 if(action==='learner-payments'&&!query.has('learnerIds'))return failure(422,'admin_validation','Learner identifiers required.');
 let body;
 if(request.method==='POST'){
  let raw;try{raw=await bounded(request.body,action==='business-grant'?2900000:['content-write','content-structure-write','content-import-review'].includes(action)?300000:8192);}catch(error){return error.message==='timeout'?failure(408,'admin_timeout','Request timed out.'):failure(413,'admin_validation','Request too large.');}
  if(Object.hasOwn(businessInputs,action)||action==='login'||action==='notes'||action==='withdrawals'||action==='contact-marks'||action==='content-price'||action==='content-write'||action==='content-structure-write'||action==='content-import-review'){
   if(!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get('content-type')||''))return failure(422,'admin_validation','JSON required.');
   try{body=JSON.stringify((businessInputs[action]??(action==='withdrawals'?withdrawalInput:action==='contact-marks'?contactMarkInput:action==='content-import-review'?importInput:action==='content-price'?contentPriceInput:action==='content-write'?contentInput:action==='content-structure-write'?contentStructureInput:action==='login'?loginSchema:noteInput)).parse(JSON.parse(raw)));}catch{return failure(422,'admin_validation','Invalid request input.');}
   outgoing.set('Content-Type','application/json');
  }else if(raw)return failure(422,'admin_validation','Logout body must be empty.');
 }
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),8000);
 try{
 if(action==='ratings'){
  const profileQuery=new URLSearchParams({limit:'100',offset:'0',sort:'telegramUserId',direction:'asc'});
  if(query.has('username'))profileQuery.set('username',query.get('username'));
  const profiles=[];const seen=new Set();let pageOffset=0;
  while(true){
   profileQuery.set('offset',String(pageOffset));
   const upstream=await fetcher(config.api+'/api/v1/admin/learners?'+profileQuery,{method:'GET',headers:outgoing,redirect:'error',cache:'no-store',signal:controller.signal});
   if(upstream.status!==200||!upstream.headers.get('content-type')?.startsWith('application/json'))throw new Error('upstream');
   const page=directory.parse(JSON.parse(await bounded(upstream.body,262144)));
   if(page.limit!==100||page.offset!==pageOffset||page.items.length>100)throw new Error('upstream page');
   for(const item of page.items){
    if(seen.has(item.telegramUserId))throw new Error('upstream identity');
    seen.add(item.telegramUserId);profiles.push(item);
   }
   if(!page.hasMore)break;
   if(page.items.length===0||profiles.length>5000)throw new Error('upstream page');
   pageOffset+=page.items.length;
  }
  const completedCount=item=>item.completedLessons??0;
  const compareIds=(left,right)=>{const a=BigInt(left),b=BigInt(right);return a<b?-1:a>b?1:0;};
  const proProfiles=profiles.filter(item=>item.catalogAccess===true);
  const rankPool=proProfiles.filter(item=>completedCount(item)>0).length;
  const rankById=new Map();let previousScore=null;let currentRank=0;
  [...proProfiles].sort((left,right)=>completedCount(right)-completedCount(left)||compareIds(left.telegramUserId,right.telegramUserId)).forEach((item,index)=>{
   const score=completedCount(item);
   if(score!==previousScore){currentRank=index+1;previousScore=score;}
   rankById.set(item.telegramUserId,score>0?currentRank:rankPool+1);
  });
  const all=proProfiles.map(item=>{
   const startedLessons=item.startedLessons??0;
   const completedLessons=completedCount(item);
   return {rank:rankById.get(item.telegramUserId),rankPool,learner:item,startedLessons,completedLessons,
    completionRate:startedLessons?Math.round(10000*completedLessons/startedLessons)/100:null};
  }).sort((left,right)=>left.rank-right.rank||right.completedLessons-left.completedLessons||compareIds(left.learner.telegramUserId,right.learner.telegramUserId));
  const total=all.length;const offset=Number(query.get('offset')??0);const limit=Number(query.get('limit')??25);
  const items=all.slice(offset,offset+limit);
  const progress=all.flatMap(item=>item.completionRate===null?[]:[item.completionRate]);
  const averageProgress=progress.length?Math.round(100*progress.reduce((sum,value)=>sum+value,0)/progress.length)/100:null;
  const topCompleted=all.reduce((maximum,item)=>Math.max(maximum,item.completedLessons),0);
  return Response.json(ratings.parse({items,total,limit,offset,hasMore:offset+items.length<total,
   summary:{ranked:rankPool,topCompleted,averageProgress}}),{headers});
 }
 if(action==='learners'&&derivedLearnerSorts.includes(query.get('sort'))){
  const sort=query.get('sort');
  const direction=query.get('direction')==='asc'?1:-1;
  const filterQuery=new URLSearchParams(query);
  for(const key of ['sort','direction','limit','offset'])filterQuery.delete(key);
  const profiles=await fetchAllLearnerProfiles(fetcher,config,outgoing,controller,filterQuery);
  let summaryByLearner=null;
  if(sort==='payments'||sort==='total'){
   const summaries=await summarizePayments(fetcher,config,outgoing,controller,profiles.map(item=>item.telegramUserId),{start:query.get('start'),end:query.get('end')});
   summaryByLearner=new Map(summaries.map(item=>[item.learnerId,item]));
  }
  const valueFor=item=>sort==='name'?learnerDirectoryName(item):sort==='progress'?learnerDirectoryProgress(item):sort==='status'?learnerDirectoryStatusRank(item):sort==='payments'?summaryByLearner.get(item.telegramUserId)?.paymentsCount??0:sort==='total'?BigInt(summaryByLearner.get(item.telegramUserId)?.paidTotalTiyin??'0'):item.telegramUserId;
  const ordered=[...profiles].sort((left,right)=>{
   const a=valueFor(left),b=valueFor(right);
   const result=typeof a==='string'?a.localeCompare(b,'uz',{sensitivity:'base'}):typeof a==='bigint'?a<b?-1:a>b?1:0:a-b;
   return result*direction||compareLearnerDirectoryIds(left,right);
  });
  const total=ordered.length,offset=Number(query.get('offset')??0),limit=Number(query.get('limit')??25);
  const items=ordered.slice(offset,offset+limit);
  return Response.json(directory.parse({items,total,limit,offset,hasMore:offset+items.length<total}),{headers});
 }
 if(action==='learner-payments'){
  const learnerIds=query.get('learnerIds').split(',');
  const items=await summarizePayments(fetcher,config,outgoing,controller,learnerIds,{includeProfiles:query.get('includeProfiles')==='1',start:query.get('start'),end:query.get('end')});
  return Response.json(learnerPayments.parse({items}),{headers});
 }
 const outgoingQuery=new URLSearchParams(query);const analyticsRoute=Object.hasOwn(analyticsSchemas,action)?analyticsPath(action,outgoingQuery):null;
 const upstreamBody=action==='business-delete-transaction'||action==='business-delete-withdrawal'||action==='business-edit-withdrawal'?(()=>{const payload=JSON.parse(body);delete payload.transactionId;delete payload.withdrawalId;return JSON.stringify(payload);})():body;
 const upstream=await fetcher(config.api+'/api/v1/admin/'+(analyticsRoute??(Object.hasOwn(businessSchemas,action)?businessPath(action,body):action))+(outgoingQuery.size?'?'+outgoingQuery.toString():''),{method:request.method,headers:outgoing,body:upstreamBody,redirect:'error',cache:'no-store',signal:controller.signal});
 const setCookie=upstream.headers.get('set-cookie');
 const raw=await bounded(upstream.body,Object.hasOwn(contentSchemas,action)||action==='export'||action==='notifications'||(action==='notes'&&request.method==='GET')?1048576:262144);
 if(Object.hasOwn(errors,upstream.status)){
  const data=JSON.parse(raw);const [code,message]=errors[upstream.status];
  if(action==='content-price'&&upstream.status===401&&data?.error?.code==='admin_reauthentication_failed')return failure(401,'admin_reauthentication_failed','Current administrator password is incorrect. Enter it again.');
  if(upstream.status===403&&data?.error?.code==='admin_forbidden')return failure(403,'admin_forbidden',Object.hasOwn(businessSchemas,action)?'Permission for this business operation is required.':action==='withdrawals'?'Revenue withdrawal permission is required.':['content-write','content-structure-write','content-price'].includes(action)?'Content writing permission required.':'Note writing permission required.');
  if(data?.error?.code!==code||typeof data.error.message!=='string'||data.error.message.length>1024)throw new Error('upstream');
  return failure(upstream.status,code,message);
 }
 if(action==='logout'){
  if(upstream.status!==204||raw||!safeCookie(setCookie,true))throw new Error('upstream');
  return new Response(null,{status:204,headers:{...headers,'Set-Cookie':setCookie}});
 }
 if(upstream.status!==200||!upstream.headers.get('content-type')?.startsWith('application/json'))throw new Error('upstream');
 if(action==='login'?!safeCookie(setCookie):action==='session'?(setCookie!==null&&!safeCookie(setCookie)):setCookie!==null)throw new Error('upstream');
 const data=(analyticsSchemas[action]??businessSchemas[action]??contentSchemas[action]??(action==='withdrawals'?(request.method==='GET'?withdrawals:withdrawal):action==='export'?report:action==='contact-marks'?contactMark:action==='notifications'?notifications:action==='notification'?notification:action==='overview'?overview:action==='learners'?directory:action==='payments'?payments:action==='payment'?payment:action==='notes'?(request.method==='GET'?notes:note):session)).parse(JSON.parse(raw));
 if((['learners','payments','notifications'].includes(action)||(action==='withdrawals'&&request.method==='GET')||(action==='notes'&&request.method==='GET'))&&(data.limit!==Number(query.get('limit')??25)||data.offset!==Number(query.get('offset')??0)||data.items.length>data.limit))throw new Error('upstream');
 if(Object.hasOwn(analyticsSchemas,action)&&!analyticsIdentity(action,data,query))throw new Error('upstream analytics identity');
 if(Object.hasOwn(businessSchemas,action)&&!businessIdentity(action,data,body,query))throw new Error('upstream identity');
 if(action==='content-lesson'&&data.lesson.id!==query.get('lessonId'))throw new Error('upstream identity');
 if(action==='content-price'&&data.product!=='catalog_lifetime')throw new Error('upstream identity');
 if(['content-catalog','content-tree','content-lessons'].includes(action)&&(data.limit!==Number(query.get('limit')??25)||data.offset!==Number(query.get('offset')??0)||data.items.length>data.limit))throw new Error('upstream page');
 if(action==='content-structure-write'){
  const input=JSON.parse(body);
  if(data.kind!==input.action.split('_')[0])throw new Error('upstream identity');
 }
 if(action==='learners'&&query.has('learnerId')&&data.items.some(item=>item.telegramUserId!==query.get('learnerId')))throw new Error('upstream identity');
 if(action==='content-lessons'&&data.items.some(item=>item.unitId!==query.get('unitId')))throw new Error('upstream identity');
 if(action==='export'&&(data.resource!==resource||data.limit!==Number(query.get('limit')??25)||data.offset!==Number(query.get('offset')??0)||data.rowCount>data.limit||data.rowCount>data.total))throw new Error('upstream report');
 if(action==='payment'&&data.order.id!==query.get('orderId'))throw new Error('upstream identity');
 if(action==='withdrawals'&&request.method==='POST'&&(data.amount!==JSON.parse(body).amount||(data.sourceTransactionId??null)!==(JSON.parse(body).sourceTransactionId??null)))throw new Error('upstream identity');
 if(action==='notification'&&data.id!==query.get('notificationId'))throw new Error('upstream identity');
 if(action==='notes'&&request.method==='GET'&&data.items.some(n=>n.learnerId!==query.get('learnerId')))throw new Error('upstream identity');
 return Response.json(data,{headers:{...headers,...(setCookie?{'Set-Cookie':setCookie}:{})}});
 }catch{return failure(502,'admin_upstream','Administrator service unavailable.');}
 finally{clearTimeout(timer);}
}
