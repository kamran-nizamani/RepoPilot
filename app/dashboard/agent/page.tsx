"use client";
import{useEffect,useState}from"react";import Link from"next/link";
import {parseIssueRepository,parseIssueHandoff} from "../issues/issue-results";
type RuntimeHealth={configuration:{gemini:boolean;githubWrite:boolean}};
type Patch={path:string;oldText:string;newText:string}; type FileCtx={path:string;content:string;truncated?:boolean;score?:number};
function Evidence({file}:{file:FileCtx}){const[open,setOpen]=useState(false);return <details onToggle={e=>setOpen((e.currentTarget as HTMLDetailsElement).open)}><summary>{file.path}{file.score!=null?` · score ${file.score}`:""}</summary>{open&&<pre className="code">{file.content}</pre>}</details>;}
const DEFAULT_PROMPT="Analyze this repository for a real, reproducible bug. Do not assume a framework. Inspect source and tests, identify one concrete issue, and propose the smallest safe fix.";
export default function Agent(){
 const[repoUrl,setRepoUrl]=useState("https://github.com/kamran-nizamani/AutoBugFix"),[query,setQuery]=useState("bug error failing test security retry exception"),[prompt,setPrompt]=useState(DEFAULT_PROMPT),[context,setContext]=useState<FileCtx[]>([]),[meta,setMeta]=useState<any>(null),[answer,setAnswer]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[approved,setApproved]=useState(false),[applying,setApplying]=useState(false),[result,setResult]=useState<any>(null),[stage,setStage]=useState("idle"),[health,setHealth]=useState<RuntimeHealth|null>(null);
 const [handoff,setHandoff]=useState<ReturnType<typeof parseIssueHandoff>>(null);
 const [inputReady,setInputReady]=useState(false);
 useEffect(()=>{
  try{
   const selection=parseIssueHandoff(window.location.search);
   if(selection){
    setHandoff(selection);setRepoUrl(selection.url);
    setPrompt(`Investigate issue #${selection.number} in this repository. The issue description has not been retrieved. Use the reproduction details I provide and repository evidence; ask for missing details instead of assuming the issue's contents. Propose the smallest safe fix.`);
   }
  }catch{setRepoUrl("");setError("Invalid issue handoff. Enter the repository and problem manually.");}
  finally{setInputReady(true);}
 },[]);
 function changeRepo(value:string){
  setRepoUrl(value);
  if(handoff){setHandoff(null);setPrompt(DEFAULT_PROMPT);}
  clearRun();
 }
 function clearRun(){setStage("idle");setError("");setAnswer(null);setResult(null);setApproved(false);setContext([]);setMeta(null);setHealth(null);}
 async function run(){
  if(!inputReady||busy||applying)return;
  clearRun();
  let repository:ReturnType<typeof parseIssueRepository>;
  try{repository=parseIssueRepository(repoUrl);}
  catch(e){setError(e instanceof Error?e.message:"Invalid repository URL.");return;}
  setBusy(true);setStage("checking");
  let failureStage="configuration-error";
  try{
   const hr=await fetch("/api/health",{cache:"no-store"});
   const hd=await hr.json().catch(()=>null);
   if(!hr.ok||typeof hd?.configuration?.gemini!=="boolean"||typeof hd?.configuration?.githubWrite!=="boolean")throw Error("Runtime status could not be checked. Please try again.");
   setHealth({configuration:hd.configuration});
   if(!hd.configuration.gemini)throw Error("Gemini is not configured on RepoPilot. Add GEMINI_API_KEY server-side, then restart or redeploy.");
   failureStage="retrieval-error";setStage("retrieving");
   const focusPath=(query.match(/(?:^|\s)([\w./-]+\.(?:py|ts|tsx|js|jsx|java|go|rs))(?=\s|$)/i)||[])[1]||"";
   const cr=await fetch("/api/context",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repoUrl:repository.url,query,focusPath})});
   const cd=await cr.json();
   if(!cr.ok)throw Error(cd?.error||"Context retrieval failed.");
   if(typeof cd?.repository!=="string"||!cd.repository||typeof cd?.branch!=="string"||!cd.branch||!Array.isArray(cd?.files))throw Error("Invalid repository evidence response.");
   if(cd.repository.toLowerCase()!==repository.repository.toLowerCase())throw Error("Repository evidence did not match the requested repository.");
   // The selected repository, not untrusted response identity, is the write target.
   const evidence={...cd,repository:repository.repository};
   setContext(evidence.files);setMeta(evidence);failureStage="proposal-error";setStage("proposing");
   const ar=await fetch("/api/propose",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt,context:JSON.stringify(evidence),focusPath})});
   const ad=await ar.json();
   if(!ar.ok)throw Error(ad?.error||"Patch proposal failed.");
   if(!Array.isArray(ad?.proposal?.patches))throw Error("Invalid patch proposal.");
   setAnswer(ad.proposal);setStage("review");
   try{const history=JSON.parse(localStorage.getItem("repopilot-runs")||"[]");history.unshift({at:new Date().toISOString(),repo:repository.url,status:"proposal-ready",patches:ad.proposal.patches.length});localStorage.setItem("repopilot-runs",JSON.stringify(history.slice(0,50)))}catch{}
  }catch(e){setStage(failureStage);setError(e instanceof Error?e.message:"Agent failed")}finally{setBusy(false)}
 }
 function reject(){setApproved(false);setAnswer(null);setStage("rejected");setResult(null)} async function apply(){if(busy||applying||result||!answer?.patches?.length||!approved||!meta?.repository||!meta?.branch)return;setStage("applying");setApplying(true);setError("");try{const branch="repopilot/approved-"+Date.now();const base=meta.branch;const r=await fetch("/api/apply",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({repo:meta.repository,branch,base,files:answer.patches.map((p:Patch)=>({path:p.path,content:p.newText,oldText:p.oldText})),message:"fix: apply RepoPilot approved patch",createPr:true,approved:true})});const d=await r.json();if(!r.ok)throw Error(d.error);setResult(d);setStage("applied")}catch(e){setStage("apply-error");setError(e instanceof Error?e.message:"Apply failed")}finally{setApplying(false)}}
 return <div className="shell"><nav className="nav"><Link href="/" className="brand"><span className="logo">R</span>RepoPilot</Link><div className="navlinks"><Link href="/dashboard">Workspace</Link><Link href="/dashboard/issues">Issues</Link><Link href="/dashboard/runs">Runs</Link></div><span className="pill">AI + approval gate</span></nav><main className="workspace"><div className="dashgrid"><aside className="side"><div className="sideTitle">Agent workspace</div><div className="sideItem active">✦ Diagnose</div><div className="sideItem">◇ Patch proposal</div><div className="sideItem">✓ Human approval</div><div className="sideItem">↗ GitHub PR</div></aside><section className="content"><div className="eyebrow">CONTROLLED AI ENGINEERING</div><h1>Diagnose → patch → human approval → PR.</h1><p className="muted">RepoPilot retrieves repository evidence, prepares an exact patch proposal, then waits for your approval before any GitHub write.</p><div className="two"><div className="panel"><span className="tag">INPUT</span><h3>What should the agent investigate?</h3>{handoff&&<div className="panel"><b>Selected issue #{handoff.number}</b><p className="muted">Review the issue on GitHub and add its reproduction details below. No issue text was imported and nothing runs automatically.</p><a href={handoff.issueUrl} target="_blank" rel="noreferrer">Open selected issue ↗</a></div>}<input className="agentinput" value={repoUrl} disabled={busy||applying} onChange={e=>changeRepo(e.target.value)} placeholder="GitHub repository URL"/><input className="agentinput" value={query} disabled={busy||applying} onChange={e=>{setQuery(e.target.value);clearRun()}} placeholder="Context search query"/><textarea className="agentbox" rows={6} value={prompt} disabled={busy||applying} onChange={e=>{setPrompt(e.target.value);clearRun()}}/><button className="btn" onClick={run} disabled={!inputReady||busy||applying}>{busy?"Analyzing + preparing patch…":"Run agent →"}</button></div><div className="panel"><span className="tag">GUARDRAILS</span><h3>Human-controlled execution</h3><div className="rowline"><span>Read source</span><b className="good">ON</b></div><div className="rowline"><span>AI diagnosis</span><b className="good">ON</b></div><div className="rowline"><span>Patch proposal</span><b className="good">ON</b></div><div className="rowline"><span>GitHub write</span><b className="warn">APPROVAL</b></div></div></div>{health&&<div className="panel"><span className="tag">RUNTIME CONFIGURATION</span><div className="rowline"><span>Gemini key</span><b className={health.configuration.gemini?"good":"warn"}>{health.configuration.gemini?"CONFIGURED":"MISSING"}</b></div><div className="rowline"><span>GitHub write credential</span><b className={health.configuration.githubWrite?"good":"warn"}>{health.configuration.githubWrite?"CONFIGURED":"MISSING"}</b></div><p className="muted">Configuration presence only, not credential validity or write authorization.</p></div>}{error&&<div className="panel error">{error}</div>}{stage!=="idle"&&<div className="panel"><span className="tag">WORKFLOW</span><div className="rowline"><span>Check runtime</span><b className={health?.configuration.gemini?"good":"warn"}>{stage==="checking"?"RUNNING":health?.configuration.gemini?"DONE":health?"BLOCKED":stage==="configuration-error"?"FAILED":"WAITING"}</b></div><div className="rowline"><span>1. Retrieve evidence</span><b className={meta?"good":"warn"}>{meta?"DONE":stage==="retrieving"?"RUNNING":stage==="retrieval-error"?"FAILED":"WAITING"}</b></div><div className="rowline"><span>2. Generate proposal</span><b className={answer?"good":"warn"}>{answer?"DONE":stage==="proposing"?"RUNNING":stage==="proposal-error"?"FAILED":stage==="rejected"?"REJECTED":"WAITING"}</b></div><div className="rowline"><span>3. Human approval</span><b className={approved?"good":"warn"}>{approved?"APPROVED":stage==="rejected"?"REJECTED":answer?.patches?.length?"REQUIRED":"WAITING"}</b></div><div className="rowline"><span>4. GitHub write</span><b className={result?"good":"warn"}>{result?"COMPLETED":applying?"RUNNING":stage==="apply-error"?"FAILED":approved?"READY":"BLOCKED UNTIL APPROVAL"}</b></div></div>}{answer&&<div className="panel"><span className="tag">PROPOSAL — HUMAN REVIEW REQUIRED</span><h3>{answer.summary||"Proposed change"}</h3>{answer.patches?.length?<div>{answer.patches.map((p:Patch,i:number)=><details key={p.path+i} open className="panel"><summary>{p.path}</summary><pre className="code">- {p.oldText}{"\n"}+ {p.newText}</pre></details>)}<div className="rowline"><label><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> I reviewed the proposed patch and explicitly approve writing these changes to a new GitHub branch.</label></div><div className="rowline"><button className="btn" disabled={!approved||busy||applying||Boolean(result)} onClick={apply}>{applying?"Applying approved patch…":"Approve & create GitHub PR →"}</button><button className="btn" disabled={applying||Boolean(result)} onClick={reject}>Reject proposal</button></div></div>:<p className="muted">No safe exact patch was proposed from the available evidence.</p>}<h4>Verification</h4><ul>{(answer.verification||[]).map((x:string)=><li key={x}>{x}</li>)}</ul><h4>Risks</h4><ul>{(answer.risks||[]).map((x:string)=><li key={x}>{x}</li>)}</ul></div>}{result&&<div className="panel"><span className="tag">GITHUB</span><h3>Pull request created</h3><p className="muted">Branch: {result.branch}</p>{result.prUrl&&<a className="btn" href={result.prUrl} target="_blank" rel="noreferrer">Open pull request ↗</a>}</div>}{meta&&<div className="panel"><span className="tag">REPOSITORY EVIDENCE</span><p className="muted">{meta.repository} · {meta.branch} · {meta.fileCount} relevant files from {meta.scannedFileCount} scanned</p>{context.map((f,i)=><Evidence key={f.path+i} file={f}/>) }</div>}</section></div></main></div>}
