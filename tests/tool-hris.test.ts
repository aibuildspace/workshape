import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Actor, type Role } from "../src/lib/accounts";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { setDepartmentTool } from "../src/lib/module-setup";
import { changeHR, hrQueue, hrWorkspace, previewPay } from "../src/lib/hris";
import { checkReference, suggestRules } from "../src/lib/hris-references";
import { amount, countryFor, jurisdictions, nextDay, ruleFields, serviceTemplate } from "../src/lib/hris-fields";
import { calendarDraft } from "../src/lib/hris-calendars";
import { calculatePay, timeDays, type Ledger } from "../src/lib/hris-calculations";
import { db } from "../src/lib/db";
import { assignedPayrollWork, configurePayrollAccounts, connectPayroll, payrollWorkspace, processPayrollPayment,
  submitPayrollBatch } from "../src/lib/payroll";
import { approvalLines, components, mappingInput, paymentLines } from "../src/lib/payroll-posting";
import { financialReport, saveReportingAccounts } from "../src/lib/finance-reports";
import { financeDetail, financeLedgerPostings, installFinance } from "../src/lib/finance";
import { updateEmployeeRecord } from "../src/lib/organisation";
import { teamToolCatalog, workDate } from "../src/lib/team-tools";

process.env.WORKSHAPE_DB = ":memory:";
const rules = { annual:4,personal:2,currency:"AUD",contribution:12,loading:0,holidayRate:2,cap:null,
  holidays:[{day:"2025-01-01",name:"New Year"}],source:"https://example.invalid/",published:null,evidence:"Synthetic policy" };
const proposal = { operation:"propose",region:"AU-NSW",effective:"2025-01-01",base:null,rules };

function fixture(tag:string) {
  const account = (name:string,role:Role,managerEmail?:string) => {
    const email = tag+name+"@hris.invalid";
    createAccount({name,email,role,managerEmail,password:"Fictional HRIS test password"});
    return accountByEmail(email)!;
  };
  const owner = account("Owner","function_owner"), hr = account("Coordinator","hr"), manager = account("Manager","manager");
  const worker = account("Worker","employee",manager.email), other = account("Other","manager"), outsider=account("Outside","employee");
  const {id} = createDomain(owner,"HRIS "+tag);
  const install = (installed:boolean) => setDepartmentTool(owner,{domainId:id,templateId:"hris",installed});
  install(true);
  for (const u of [hr,manager,worker,other]) setDomainMember(owner,id,u.id,u===hr?"admin":"user");
  const read = (user:Actor,day="2025-12-31") => hrWorkspace(user,id,day);
  const save = (user:Actor,input:unknown) => changeHR(user,id,input);
  const decide = () => {
    const draft = read(owner).admin!.policies.find(p=>p.state==="pending")!;
    return {operation:"decide",id:draft.id,impact:draft.impact!.fingerprint,approve:true};
  };
  const terms = {operation:"terms",userId:worker.id,region:"AU-NSW",base:null,effective:"2025-01-01",
    terms:{role:"Tester",type:"Full-time",schedule:[8,8,8,8,8,0,0],rate:40,annual:40,personal:8}};
  const setup = () => { save(hr,proposal); save(owner,decide()); save(hr,terms); };
  const request = {operation:"submit",kind:"Annual",start:"2025-01-01",end:"2025-01-02",hours:0,requestKey:randomUUID()};
  return {owner,hr,manager,worker,other,outsider,id,install,read,save,decide,terms,setup,request};
}

test("HRIS rules require owner approval, preserve effective versions and enforce membership",()=>{
  const {owner,hr,worker,manager,outsider,id,install,read,save,decide,terms} = fixture("rules");
  assert.throws(()=>read(outsider),/access/);
  assert.equal(teamToolCatalog(outsider).length,0);
  assert.throws(()=>save({...manager,role:"function_owner"},proposal),/access/);
  assert.throws(()=>save(worker,terms),/access/);
  save(hr,proposal);
  const approval = decide();
  assert.throws(()=>save(hr,approval),/access/);
  assert.throws(()=>save(hr,terms),/Approve country/);
  save(owner,approval);
  assert.throws(()=>save(owner,approval),/changed/);
  save(hr,terms);
  const original = read(worker).me.balance!;
  assert.deepEqual(original,{annual:200,personal:88,currency:"AUD",liability:800000,deficit:""});
  save(hr,{...proposal,effective:"2026-01-01",base:approval.id,rules:{...rules,annual:5}});
  const change = decide();
  assert.equal(read(worker,"2026-12-31").me.balance?.annual,360);
  save(owner,change);
  assert.equal(read(worker,"2026-12-31").me.balance?.annual,400);
  assert.deepEqual(read(worker).me.balance,original);
  install(false);
  assert.throws(()=>read(owner),/access/);
  assert.throws(()=>save(hr,terms),/access/);
  install(true);
  assert.deepEqual(read(worker).me.balance,original);
  setDomainMember(owner,id,hr.id,"user");
  assert.equal(read(hr).admin,null);
  assert.throws(()=>save(hr,proposal),/access/);
});

test("scheduled leave excludes holidays, protects manager and employee access, and reserves balances exactly once",()=>{
  const {owner,worker,manager,other,id,install,read,save,setup,request} = fixture("leave");
  setup();
  save(worker,request); save(worker,request);
  const me = read(worker).me;
  assert.equal(me.entries.length,1);
  assert.deepEqual(me.entries[0].days,{"2025-01-02":8});
  assert.equal(me.balance?.annual,200);
  assert.equal(me.projected?.annual,231.23);
  assert.throws(()=>save(worker,{...request,requestKey:randomUUID()}),/overlap/);
  assert.throws(()=>save(worker,{...request,start:"2025-01-03",end:"2025-02-01",requestKey:randomUUID()}),/Insufficient/);
  const review = {operation:"review", id:me.entries[0].id,approve:true,note:"Confirmed"};
  assert.equal(hrQueue(manager).length,1);
  assert.equal(read(other).team.length,0);
  assert.equal(read(manager).admin,null);
  assert.equal(JSON.stringify(read(manager)).includes('"rate":40'),false);
  for (const u of [owner,worker,other]) assert.throws(()=>save(u,review),/access/);
  install(false);
  assert.equal(hrQueue(manager).length,0);
  install(true);
  save(manager,review);
  assert.throws(()=>save(manager,review),/changed/);
  assert.equal(read(worker).me.balance?.annual,192);
  assert.equal(hrQueue(manager).length,0);
  const day = nextDay(workDate(),7-new Date(workDate()).getUTCDay()+1);
  const pending = {...request,start:day,end:day,requestKey:randomUUID()};
  save(worker,pending);
  const entry = read(worker).me.entries[0];
  updateEmployeeRecord(owner,{personId:worker.id,managerId:other.id,department:"People",jobTitle:"Tester",expectedRevision:1});
  assert.equal(hrQueue(manager).length,0);
  assert.equal(read(manager).team.length,0);
  for (const u of [manager,other]) assert.throws(()=>save(u,{...review,id:entry.id}),/access/);
  save(worker,{operation:"cancel",state:"pending",id:entry.id});
  save(worker,{...pending,requestKey:randomUUID()});
  const next = hrQueue(other)[0];
  save(other,{...review,id:next.id});
  save(worker,{operation:"cancel",state:"approved",id:next.id});
  assert.equal(read(worker).me.entries[0].state,"cancelled");
  setDomainMember(owner,id,worker.id,null);
  assert.throws(()=>read(worker),/access/);
});

test("HRIS pay preview, statement locks and Payroll handoff respect current roles and statement ownership",()=>{
  const {owner,hr,worker,manager,other,id,read,save,setup,request} = fixture("pay");
  setup();
  const period = {userId:worker.id,start:"2025-01-01",end:"2025-01-02",deductions:100};
  const preview = () => previewPay(hr,id,period);
  assert.throws(preview,/Scheduled hours/);
  save(worker,{...request,kind:"Remote",start:request.end,hours:8});
  assert.throws(preview,/pending/);
  save(manager,{operation:"review",id:hrQueue(manager)[0].id,approve:true,note:""});
  const pay = preview();
  assert.equal(pay.net,54000);
  assert.equal(pay.employer,7680);
  for (const u of [manager,worker,other]) assert.throws(()=>previewPay(u,id,period),/access/);
  const issue = {...period,operation:"issue",payDate:period.end,fingerprint:pay.fingerprint};
  assert.throws(()=>save(hr,{...issue,deductions:200}),/changed/);
  save(hr,issue);
  assert.throws(()=>save(hr,issue),/locked/);
  const slip = read(worker).me.statements[0];
  assert.equal(slip.net,pay.net);
  assert.equal(read(manager).me.statements.length,0);
  assert.equal(read(other).me.statements.length,0);
  const send = {operation:"handoff",id:slip.id};
  assert.throws(()=>save(hr,send),/unavailable/);
  setDepartmentTool(owner,{domainId:id,templateId:"payroll-handoff",installed:true});
  assert.throws(()=>save(worker,send),/access/);
  save(hr,send);
  assert.throws(()=>save(hr,send),/access/);
  const batches = payrollWorkspace(hr,"payroll",id).list;
  assert.equal(batches.length,1); assert.equal(batches[0].netCents,pay.net);
  assert.equal(JSON.stringify(batches).includes(worker.id),false);
});

test("October 2026 NSW pay separates Labour Day from annual leave and reconciles monthly contributions",()=>{
  const {owner,hr,worker,manager,id,read,save,terms,decide,request} = fixture("monthly");
  const period = {userId:worker.id,start:"2026-10-01",end:"2026-10-31",deductions:1200};
  const policy = {...proposal,effective:period.start,rules:{...rules,holidays:[{day:"2026-10-05",name:"Labour Day"}]}};
  save(hr,policy);
  const original = decide();
  save(owner,original);
  save(hr,{...terms,effective:period.start,terms:{...terms.terms,schedule:[7.6,7.6,7.6,7.6,7.6,0,0],annual:80}});
  const approve = () => save(manager,{operation:"review",id:hrQueue(manager)[0].id,approve:true,note:""});
  save(worker,{...request,start:"2026-10-02",end:"2026-10-09"});
  approve();
  const leave = read(worker,period.end).me.entries[0];
  assert.deepEqual(leave.days,{"2026-10-02":7.6,"2026-10-06":7.6,"2026-10-07":7.6,"2026-10-08":7.6,"2026-10-09":7.6});
  // 80 opening hours + 22 of 261 weekdays earning 152 hours a year, less 38 hours taken.
  assert.equal(read(worker,period.end).me.balance?.annual,54.81);
  for (const date of [1,12,13,14,15,16,19,20,21,22,23,26,27,28,29,30]) {
    const day = "2026-10-" + String(date).padStart(2,"0");
    save(worker,{...request,kind:"On site",start:day,end:day,hours:7.6,requestKey:randomUUID()});
    approve();
  }
  const preview = () => previewPay(hr,id,period);
  const base = preview();
  assert.equal(base.gross,668800);
  assert.equal(base.employer,80256);
  save(hr,{...policy,base:original.id,rules:{...policy.rules,loading:17.5}});
  save(owner,decide());
  const issue = {operation:"issue",...period,payDate:period.end};
  assert.throws(()=>save(hr,{...issue,fingerprint:base.fingerprint}),/changed/);
  const pay = preview();
  assert.equal(pay.lines.length,22);
  assert.equal(pay.lines.filter(l=>l.worked).length,16);
  const holiday = pay.lines.find(l=>l.day==="2026-10-05")!;
  assert.equal(holiday.category,"Labour Day");
  assert.equal(holiday.cents,30400);
  assert.deepEqual(pay.lines.filter(l=>l.category==="Annual").map(l=>l.cents),Array(5).fill(35720));
  assert.equal(pay.gross,695400);
  assert.equal(pay.net,575400);
  assert.equal(pay.employer,83448);
  assert.equal(pay.lines.reduce((sum,l)=>sum+l.contribution,0),pay.employer);
  save(hr,{...issue,fingerprint:pay.fingerprint});
  assert.equal(read(worker,period.end).me.statements[0].employer,pay.employer);
  assert.throws(()=>save(manager,{operation:"correct",id:leave.id,reason:"Change annual leave"}),/locked/);
});

test("all regional presets support a January pay run with leave, paid holidays and balanced payroll journals",()=>{
  assert.equal(jurisdictions.length,103);
  assert.equal(new Set(jurisdictions.map(j=>j.region)).size,jurisdictions.length);
  for (const {region} of jurisdictions) {
    const country = countryFor(region)!;
    const {currency} = country;
    const version = {id:1,region,effective:"2026-01-01",author:"HR",created:"2026-01-01"};
    const holidays = ["2026","2027"].flatMap(year=>calendarDraft(region,year)!.holidays);
    const policy = ruleFields.parse({...rules,currency,holidays,source:country.source,contribution:country.contribution ?? 10,
      annual:country.annual ?? 2,personal:country.personal ?? 1});
    const book: Ledger = {
      policies:[{...version,state:"approved",base:null,reviewer:"Owner",reviewed:"2026-01-01",rules:policy}],
      terms:[{...version,type:"Full-time",role:"Tester",rate:101,annual:200,personal:0,schedule:[7.5,7.5,7.5,7.5,7.5,0,0]}],
      adjustments:[],entries:[],
    };
    const start = "2026-01-01", end = "2026-01-31";
    const days = timeDays(book,"Annual",start,"2026-01-29",0);
    const entry = {id:1,start,end:"2026-01-29",days,userId:"Employee",managerId:"Manager",state:"approved" as const,
      submitted:start,decision:null,decided:start,cancelled:null,correction:null};
    book.entries.push({...entry,kind:"Annual"},{...entry,id:2,kind:"Remote",start:"2026-01-30",end:"2026-01-30",days:{"2026-01-30":7.5}});
    const pay = calculatePay(book,start,end,100);
    const holidayCount = currency==="INR" || currency==="SGD" || (currency==="GBP" && region!=="GB-SCT") ? 1 : 2;
    assert.equal(Object.keys(days).length,21-holidayCount,region);
    assert.equal(pay.lines.filter(l=>!l.entryId).length,holidayCount,region);
    assert.equal(pay.currency,currency);
    assert.equal(pay.gross,22*(currency==="JPY"?75800:75750),region);
    assert.equal(pay.net,pay.gross-10000);
    assert.equal(pay.employer,pay.lines.reduce((sum,l)=>sum+l.contribution,0));
    const source={country:country.code,currency,periodEnd:end,leaveOpen:10000,leaveClose:30000};
    const mapping=mappingInput.parse({country:country.code,currency,entity:"Test",costCenter:"Payroll",base:0,
      accounts:Object.fromEntries(components.map(key=>[key,key]))});
    for(const plan of [{...mapping,id:1,rate:"1"},{...mapping,id:2,currency:"JPY",rate:currency==="JPY" ? "1" : "3.4321"}]){
      const journal=approvalLines(pay,source,plan);
      const net=journal.find(l=>l.account==="payable")!.credit;
      if(plan.currency===currency) assert.equal(net,pay.net);
      const settlement=paymentLines(pay.net,net,plan);
      for(const lines of [journal,settlement]) {
        assert.equal(lines.reduce((sum,l)=>sum+l.debit-l.credit,0),0,region);
        if(plan.currency==="JPY") assert.ok(lines.every(l=>(l.debit+l.credit)%100===0));
      }
    }
    if (currency==="JPY") {
      assert.equal(amount(pay.net,currency),"JPY 16576");
      assert.equal(amount(pay.employer,currency),"JPY 1668");
      assert.throws(()=>calculatePay(book,start,end,1.5),/whole JPY/);
    }
  }
  const contains = (region:string,day:string) => calendarDraft(region,day.slice(0,4))!.holidays.some(h=>h.day===day);
  assert.equal(contains("AU-NSW","2026-10-05"),true);
  assert.equal(contains("AU-VIC","2026-10-05"),false);
  assert.equal(contains("AU-QLD","2026-08-12"),false);
  assert.equal(contains("AU-NT","2027-12-24"),false);
  assert.equal(contains("SG-NAT","2026-11-09"),true);
  assert.equal(contains("GB-NIR","2027-03-17"),true);
  assert.equal(contains("GB-WLS","2027-03-17"),false);
  assert.equal(calendarDraft("NZ-AUK","2026"),undefined);
  assert.equal(calendarDraft("US-CA","2030"),undefined);
});

test("Japanese payroll keeps yen through handoff, posts AUD actuals and reverses the settled batch",()=>{
  const {owner,hr,manager,worker,other,id,read,save,terms,decide}=fixture("yen");
  const region = "JP-NAT";
  assert.throws(()=>save(hr,{...proposal,region}),/JPY/);
  assert.throws(()=>save(hr,{...proposal,rules:{...rules,annual:3}}),/4 annual/);
  save(hr,{...proposal,region,rules:{...rules,currency:"JPY",annual:0}});
  const approval=decide();
  assert.equal(db().prepare("SELECT currency FROM hr_policy_rules WHERE policy_id=?").get(approval.id)?.currency,"JPY");
  assert.equal(db().prepare("SELECT name FROM hr_policy_holidays WHERE policy_id=?").get(approval.id)?.name,"New Year");
  assert.throws(()=>save(manager,approval),/access/);
  save(owner,approval);
  save(hr,{...terms,region});
  const period={userId:worker.id,start:"2025-01-01",end:"2025-01-01",deductions:0};
  const pay=previewPay(hr,id,period);
  save(hr,{operation:"issue",...period,payDate:period.end,fingerprint:pay.fingerprint});
  const slip=read(worker).me.statements[0];
  assert.equal(slip.currency,"JPY");
  setDepartmentTool(owner,{domainId:id,templateId:"payroll-handoff",installed:true});
  const handoff={operation:"handoff",id:slip.id};
  save(hr,handoff);
  const batch=payrollWorkspace(hr,"payroll",id).list[0];
  assert.equal(read(worker).me.statements[0].batchId,null);
  assert.equal(batch.currency,"JPY");
  assert.equal(batch.netCents,32000);
  const finance=createDomain(owner,"Yen Finance").id;
  installFinance(owner,finance);
  setDomainMember(owner,finance,other.id,"admin");
  connectPayroll(owner,id,{financeId:finance,reviewerId:other.id,revision:0});
  const send={payDate:period.end,payees:"1",amount:"320",send:true,revision:1};
  assert.throws(()=>submitPayrollBatch(hr,id,batch.id,{...send,amount:"321"}),/issued HRIS/);
  submitPayrollBatch(hr,id,batch.id,send);
  const view=()=>payrollWorkspace(other,"finance",finance,batch.id);
  const process=(input:unknown)=>processPayrollPayment(other,finance,batch.id,input);
  const accounts=Object.fromEntries(components.map((key,i)=>[key,String(5000+i)]));
  const mapping={country:"JP",currency:"AUD",entity:"Tokyo",costCenter:"HQ",base:0,accounts};
  const configure=(input:unknown)=>configurePayrollAccounts(other,finance,input);
  assert.throws(()=>configurePayrollAccounts({...manager,role:"function_owner"},finance,mapping),/unavailable/);
  assert.throws(()=>configure({...mapping,accounts:{...accounts,bank:accounts.payable}}),/separate/);
  assert.throws(()=>configure({...mapping,accounts:{}}),/codes/);
  const wrong=configure({...mapping,country:"AU"});
  assert.throws(()=>configure({...mapping,currency:"USD"}),/same reporting/);
  const mapId=configure(mapping);
  const prepare={action:"prepare",mapId,rate:"0.01",revision:2};
  assert.throws(()=>processPayrollPayment(owner,finance,batch.id,prepare),/assigned/);
  assert.throws(()=>process({...prepare,mapId:wrong}),/country/);
  assert.throws(()=>process({action:"approve",revision:2}),/Prepare/);
  assert.throws(()=>process({...prepare,rate:"0"}),/rate/);
  process(prepare);
  const next=configure({...mapping,base:mapId});
  assert.throws(()=>configure({...mapping,base:mapId}),/changed/);
  assert.throws(()=>process({action:"approve",revision:3}),/current account/);
  process({...prepare,mapId:next,revision:3});
  const approve={action:"approve",revision:4};
  process(approve);
  assert.throws(()=>process(approve),/changed/);
  const review=view().posting!;
  assert.equal(review.reconciled,true);
  assert.equal(review.journals.length,1);
  assert.equal(review.journals[0].lines.find(l=>l.account===accounts.payable)?.credit,320);
  const ledger=financeLedgerPostings(other,finance,{period:"2025-01",journal:review.journals[0].ref});
  assert.equal(ledger.rows.length,review.preview.length);
  const actuals=financeDetail(other,finance,"2025-01");
  assert.equal(actuals.payrollCurrency,"AUD");
  assert.equal(actuals.comparison.find(l=>l.account===accounts.payable && l.costCenter==="HQ")?.actual,-320);
  // Simulate a mismatch outside the application and verify settlement stops.
  const edit=db().prepare("UPDATE finance_ledger_entries SET account=? WHERE id=?");
  edit.run("OTHER",ledger.rows[0].id);
  assert.equal(view().posting?.reconciled,false);
  assert.throws(()=>process({action:"record",revision:5,paidDate:"2025-01-02",amount:"320",bankAmount:"3.20",paymentRef:"FAIL"}),/reconcile/);
  edit.run(ledger.rows[0].account,ledger.rows[0].id);
  assert.ok(!JSON.stringify([ledger,review]).includes(worker.id));
  assert.throws(()=>financeLedgerPostings(hr,finance,{period:"2025-01"}),/unavailable/);
  assert.equal(payrollWorkspace(hr,"payroll",id,batch.id).posting,null);
  configure({...mapping,base:next,accounts:{...accounts,bank:"NEW"}});
  const record={action:"record",revision:5,amount:"320",paidDate:"2025-02-01",paymentRef:"TEST-JP-01"};
  assert.throws(()=>process(record),/bank debit/);
  db().prepare("INSERT INTO finance_closes(id,domain_id,period,note,signed_by,signed_at) VALUES(?,?,?,?,?,?)")
    .run(randomUUID(),finance,"2025-02","Locked",owner.id,new Date().toISOString());
  assert.throws(()=>process({...record,bankAmount:"3.40"}),/signed period/);
  assert.equal(view().selected?.status,"approved");
  assert.equal(view().posting?.journals.length,1);
  const payment={...record,bankAmount:"3.40",paidDate:"2025-03-01"};
  process(payment);
  assert.throws(()=>process(payment),/changed/);
  const settled=view().posting!;
  assert.equal(settled.reconciled,true);
  assert.deepEqual(settled.journals[1].lines.map(l=>[l.account,l.debit,l.credit]),
    [[accounts.payable,320,0],[accounts.bank,0,340],[accounts.exchange,20,0]]);
  const codes=new Set(settled.journals.flatMap(j=>j.lines.map(l=>l.account)));
  saveReportingAccounts(other,finance,{revision:0,changes:[...codes].map(account=>({
    account,label:"",group:"",subgroup:"",
    category:account===accounts.bank ? "cash" : [accounts.payable,accounts.contributions].includes(account) ? "liability" : "expense",
    activity:[accounts.payable,accounts.exchange].includes(account) ? "operating" : "",
  }))});
  const cash=()=>financialReport(other,finance,{report:"cash",start:"2025-03",period:"2025-03"});
  assert.deepEqual(cash().issues,[]);
  assert.deepEqual(cash().rows.find(r=>r.label==="Operating")?.values,[-340]);
  const reversal={action:"reverse",revision:6,reason:"External payment returned",date:"2025-03-02"};
  assert.throws(()=>processPayrollPayment(owner,finance,batch.id,reversal),/assigned/);
  process(reversal);
  assert.throws(()=>process(reversal),/changed/);
  assert.equal(view().selected?.status,"reversed");
  assert.deepEqual(cash().issues,[]);
  assert.deepEqual(cash().rows.find(r=>r.label==="Operating")?.values,[0]);
  assert.deepEqual(cash().rows.at(-1)?.values,[0]);
  assert.equal(view().posting?.reconciled,true);
  const totals=new Map<string,number>();
  for(const l of view().posting!.journals.flatMap(j=>j.lines))
    totals.set(l.account,(totals.get(l.account)??0)+l.debit-l.credit);
  assert.ok([...totals.values()].every(n=>n===0));
  assert.deepEqual(assignedPayrollWork(other),[]);
  assert.throws(()=>save(hr,handoff),/changed/);
  save(hr,{...handoff,replacement:batch.id});
  assert.equal(payrollWorkspace(hr,"payroll",id).list[0].sourceRef,batch.sourceRef+"-R1");
});

function serviceFixture(region:string,tag:string,hire="2025-01-01") {
  const f=fixture(tag);
  const {id,owner,hr,worker,save,terms,decide}=f;
  const service=serviceTemplate(region)!;
  const policy={...proposal,region,effective:hire,rules:{...rules,currency:countryFor(region)!.currency,annual:0,service}};
  function setup(schedule=[8,8,8,8,8,0,0]) {
    save(hr,policy);
    const approval=decide();
    save(owner,approval);
    save(hr,{...terms,region,effective:hire,terms:{...terms.terms,annual:0,schedule}});
    return approval.id;
  }
  const preview=(day:string)=>hrWorkspace(hr,id,day,worker.id).admin!.person.credit!;
  function ready(day:string) {
    const credit=preview(day);
    assert.equal(credit.blocker,null);
    return credit;
  }
  function grant(day:string) {
    const credit=ready(day);
    return {operation:"grant",userId:worker.id,asOf:day,verified:true,fingerprint:credit.fingerprint,requestKey:randomUUID()};
  }
  return {...f,policy,setup,preview,ready,grant};
}

test("Japan service grants require an approved schedule and confirmed attendance, preserve history and resist duplicate credits",()=>{
  const {owner,hr,manager,worker,read,save,setup,preview,ready,grant,policy,decide,terms}=serviceFixture("JP-NAT","grantJP");
  assert.throws(()=>save(hr,{...policy,rules:{...policy.rules,annual:1}}),/zero annual/);
  const altered=structuredClone(policy);
  altered.rules.service.bands[0].days=9;
  assert.throws(()=>save(hr,altered),/thresholds/);
  altered.rules.service.attendance=50;
  altered.rules.service.bands[0].days=10;
  assert.throws(()=>save(hr,altered),/thresholds/);
  policy.rules.service.bands[0].days=11;
  const base=setup();
  assert.match(preview("2025-06-30").blocker!,/2025-07-01/);
  const input=grant("2025-07-01");
  assert.equal(ready(input.asOf).due,88);
  assert.equal(read(worker).me.credit,null);
  for (const u of [manager,worker]) assert.throws(()=>save(u,input),/access/);
  assert.throws(()=>save(hr,{...input,verified:false}),/required/);
  assert.throws(()=>save(hr,{...input,hours:1000}),/required/);
  assert.throws(()=>save(hr,{...input,asOf:"2025-07-02"}),/changed/);
  save(hr,input); save(hr,input);
  assert.throws(()=>save(hr,{...input,requestKey:randomUUID()}),/changed/);
  assert.equal(read(worker,"2025-06-30").me.balance!.annual,0);
  assert.equal(read(worker).me.balance!.annual,88);
  assert.equal(read(worker).me.adjustments.length,1);
  assert.match(preview("2026-06-30").blocker!,/Already credited 88/);
  assert.equal(ready("2026-07-01").due,88);
  assert.equal(ready("2032-07-01").due,160);
  assert.throws(()=>save(hr,grant("2199-07-01")),/through today/);
  assert.throws(()=>save(hr,{...terms,region:policy.region,effective:"2025-06-01",base:read(worker).me.latest.id,
    terms:{...terms.terms,annual:0,personal:0}}),/recorded service/);
  save(hr,{...policy,base});
  assert.throws(()=>save(owner,decide()),/recorded service/);
});

test("Singapore prorates completed months, rounds half days up and only posts the increase",()=>{
  const {hr,worker,read,save,setup,preview,ready,grant,request}=serviceFixture("SG-NAT","grantSG","2025-03-14");
  setup();
  assert.match(preview("2025-06-12").blocker!,/2025-06-13/);
  const stale=grant("2025-09-13");
  const first=grant("2025-06-13");
  assert.equal(ready(first.asOf).due,16);
  save(hr,first);
  assert.throws(()=>save(hr,stale),/changed/);
  const half=ready("2025-09-13");
  assert.equal(half.days,4);
  assert.equal(half.due,16);
  save(hr,grant("2025-09-13"));
  assert.equal(read(worker).me.balance!.annual,32);
  assert.equal(ready("2026-03-13").due,24);
  assert.equal(ready("2026-09-13").annualDays,8);
  assert.equal(ready("2026-09-13").due,32);
  assert.equal(ready("2035-03-13").due,112);
  const beforeAbsence=grant("2026-01-13");
  save(worker,{...request,kind:"Unpaid",start:"2025-10-01",end:"2025-10-01"});
  assert.match(preview("2026-01-13").blocker!,/unpaid/);
  assert.throws(()=>save(hr,beforeAbsence),/changed/);
});

test("service months handle missing calendar days and leap years without drifting later anniversaries",()=>{
  const jp=serviceFixture("JP-NAT","endJP","2023-08-31");
  jp.setup();
  assert.match(jp.preview("2024-02-29").blocker!,/2024-03-01/);
  assert.equal(jp.ready("2024-03-01").effective,"2024-03-01");
  assert.equal(jp.ready("2025-03-01").days,11);
  const sg=serviceFixture("SG-NAT","endSG","2024-02-29");
  sg.setup();
  assert.equal(sg.ready("2025-02-28").completed,12);
  assert.match(sg.preview("2025-03-01").blocker!,/No further hours/);
  assert.equal(sg.ready("2025-03-28").completed,1);
  assert.equal(sg.ready("2025-03-28").annualDays,8);
});

test("manual credits, irregular schedules and locked payroll need separate reconciliation",()=>{
  const jp=serviceFixture("JP-NAT","irregular");
  jp.setup([8,8,8,7,7,0,0]);
  assert.match(jp.preview("2025-07-01").blocker!,/schedule/);
  const {hr,worker,id,save,setup,preview,grant}=serviceFixture("SG-NAT","reconcile","2024-10-01");
  setup();
  const old=grant("2024-12-31");
  const period={userId:worker.id,start:"2025-01-01",end:"2025-01-01",deductions:0};
  save(hr,{operation:"issue",...period,payDate:period.end,fingerprint:previewPay(hr,id,period).fingerprint});
  assert.throws(()=>save(hr,old),/locked/);
  const newer=grant("2025-06-30");
  save(hr,{operation:"adjust",userId:worker.id,effective:"2025-02-01",kind:"Annual",hours:12,reason:"Prior credit",requestKey:randomUUID()});
  assert.match(preview("2025-06-30").blocker!,/manual adjustments/);
  assert.throws(()=>save(hr,newer),/changed/);
});

test("official feeds and AI require live HR access, verify evidence and leave rules unchanged",async t=>{
  const {owner,hr,worker,id,read,save} = fixture("sources");
  const old=process.env.OPENAI_API_KEY;
  t.after(()=>{ if (old) process.env.OPENAI_API_KEY=old; else delete process.env.OPENAI_API_KEY; });
  process.env.OPENAI_API_KEY="synthetic-hris-test";
  const text="Standard annual leave is 5 weeks.";
  const suggestion={field:"annual",value:5,day:null,name:null,evidence:text};
  const run=(user:Actor)=>suggestRules(user,id,{region:"AU-NSW",text},AbortSignal.timeout(3000));
  let value=5;
  const provider=t.mock.method(globalThis,"fetch",async(url:unknown,init:RequestInit)=>{
    if (String(url).includes("fairwork.gov.au")) return new Response('<h2><a id="nsw"></a>NSW</h2><ul><li>Friday 1 January: New Year</li><li>Monday 4 January: Partial day only</li><li>Tuesday 5 January: Local holiday (areas observing the festival)</li></ul><h2>Another state</h2>');
    assert.ok(!String(init.body).includes(worker.email));
    return Response.json({id:"fixture-response",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"fixture",type:"message",role:"assistant",status:"completed",content:[{
        type:"output_text",text:JSON.stringify({suggestions:[{...suggestion,value}]}),annotations:[]}]}],
      usage:{input_tokens:80,output_tokens:40,total_tokens:120}});
  });
  await assert.rejects(run(worker),/access/);
  assert.equal(provider.mock.callCount(),0);
  const feed=await checkReference(hr,id,{year:2027,region:"AU-NSW",type:"holiday"});
  assert.deepEqual(feed.holidays,[{day:"2027-01-01",name:"New Year"}]); assert.equal(feed.skipped.length,2);
  provider.mock.mockImplementationOnce(async()=>new Response('<h2><a name="wa"></a>WA</h2><ul><li>Monday 2 March: Labour Day</li></ul><h2>Next</h2><li>Friday 6 March: Other</li>'));
  assert.deepEqual((await checkReference(hr,id,{year:2026,region:"AU-WA",type:"holiday"})).holidays,[{day:"2026-03-02",name:"Labour Day"}]);
  assert.deepEqual(await run(hr),[suggestion]);
  value=7; await assert.rejects(run(hr),/verified/);
  provider.mock.mockImplementationOnce(async()=>{throw new Error("unavailable");});
  await assert.rejects(run(hr));
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(run(hr),/not configured/);
  assert.equal(read(hr).admin!.policies.length,0);
  save(hr,proposal);
  assert.equal(read(owner).admin!.policies[0].state,"pending");
});

test("private employment letters, corrections, unpaid leave and schedule differences",()=>{
  const {worker,manager,hr,other,save,read,setup,id,request} = fixture("corrections");
  setup();
  const letter = {operation:"letter",userId:worker.id,title:"Working arrangements",body:"Fictional private letter",requestKey:randomUUID()};
  assert.throws(()=>save(manager,letter),/access/);
  save(hr,letter); save(hr,letter);
  assert.throws(()=>save(hr,{...letter,body:"Different content"}),/changed/);
  assert.equal(read(worker).me.letters.length,1);
  assert.equal(hrWorkspace(hr,id,undefined,worker.id).admin?.person.letters[0].body,letter.body);
  for (const u of [manager,other]) assert.equal(JSON.stringify(hrWorkspace(u,id,undefined,worker.id)).includes(letter.body),false);
  const day = request.end;
  const annual = read(worker,request.start).me.balance!.annual;
  save(worker,{...request,start:day,kind:"Unpaid"});
  const review = () => save(manager,{operation:"review",approve:true,note:"Confirmed",id:hrQueue(manager)[0].id});
  review();
  assert.equal(read(worker,day).me.balance!.annual,annual);
  const correct = {operation:"correct",reason:"Reported in error",id:read(worker).me.entries[0].id};
  assert.throws(()=>save(other,correct),/access/);
  save(manager,correct);
  assert.equal(read(worker).me.entries[0].correction,correct.reason);
  assert.throws(()=>save(manager,correct),/changed/);
  save(worker,{...request,kind:"Remote",hours:6,start:day,requestKey:randomUUID()});
  review();
  assert.equal(read(manager,day).team[0].summary.worked,6);
  const period = {userId:worker.id,start:day,end:day,deductions:0};
  const pay = previewPay(hr,id,period);
  assert.equal(pay.gross,24000);
  assert.equal(pay.lines[0].scheduled,8);
  save(hr,{operation:"issue",...period,payDate:day,fingerprint:pay.fingerprint});
  assert.throws(()=>save(manager,{...correct,id:read(worker).me.entries[0].id}),/locked/);
});

test("regional changes preserve historical payroll and require current impact review",()=>{
  const {owner,hr,worker,save,decide,read,terms,id} = fixture("impact");
  save(hr,proposal);
  const original = decide();
  save(owner,original);
  save(hr,{...proposal,base:original.id,rules:{...rules,loading:15}});
  const obsolete = decide();
  save(hr,terms);
  assert.throws(()=>save(owner,obsolete),/changed/);
  const latest = decide();
  save(owner,latest);
  assert.equal(read(worker).calendar.length,1);
  assert.equal(read(worker).me.balance!.liability,920000);
  const period={userId:worker.id,start:"2025-01-01",end:"2025-01-01",deductions:0};
  save(hr,{operation:"issue",...period,payDate:period.end,fingerprint:previewPay(hr,id,period).fingerprint});
  save(hr,{...proposal,region:"AU-VIC"});
  save(owner,decide());
  save(hr,{...terms,base:read(worker).me.latest.id,region:"AU-VIC",effective:"2025-01-02",terms:{...terms.terms,annual:0,personal:0}});
  save(hr,{...proposal,base:latest.id,rules:{...rules,contribution:14}});
  assert.throws(()=>save(owner,decide()),/locked/);
});

test("non-Australian region caps, adjustment history and casual profiles",()=>{
  const {owner,hr,worker,manager,save,decide,read,terms,request} = fixture("regional");
  const region="NZ-AUK";
  save(hr,{...proposal,region,rules:{...rules,currency:"NZD",cap:30}});
  save(owner,decide());
  save(hr,{...terms,region});
  const change = {operation:"adjust",userId:worker.id,kind:"Annual",effective:"2025-01-02",hours:-10,reason:"Opening balance fix",requestKey:randomUUID()};
  assert.throws(()=>save(manager,change),/access/);
  save(hr,change); save(hr,change);
  assert.equal(read(worker).me.adjustments.length,1);
  assert.equal(read(worker).me.balance!.annual,190);
  assert.equal(read(worker).me.balance!.currency,"NZD");
  assert.ok(read(worker,"2026-01-01").me.balance!.annual<31);
  save(hr,{...terms,region,base:read(worker).me.latest.id,effective:"2026-01-01",terms:{...terms.terms,type:"Casual",annual:0,personal:0}});
  assert.equal(read(worker,"2026-12-31").me.balance!.annual,30);
  assert.throws(()=>save(worker,{...request,start:"2026-01-02",end:"2026-01-02"}),/casual/);
});
