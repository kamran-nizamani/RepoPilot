"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {issueResults,parseIssueRepository,issueLabels,filterIssues,issueHandoffHref,type IssueResults} from "./issue-results";

export default function Issues() {
  const [url,setUrl]=useState("https://github.com/kamran-nizamani/RepoPilot");
  const [results,setResults]=useState<IssueResults|null>(null);
  const [loading,setLoading]=useState(false),[error,setError]=useState("");
  const [query,setQuery]=useState(""),[label,setLabel]=useState("");
  const visible=results?filterIssues(results.issues,query,label):[];
  const labels=results?issueLabels(results.issues):[];
  function resetFilters(){setQuery("");setLabel("");}
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  function changeUrl(value:string) {
    active.current?.abort();
    active.current=null;
    setUrl(value);setResults(null);setError("");setLoading(false);resetFilters();
  }
  async function load() {
    if(active.current||!url.trim())return;
    setResults(null);setError("");resetFilters();
    let repository:ReturnType<typeof parseIssueRepository>;
    try { repository=parseIssueRepository(url); }
    catch(e){setError(e instanceof Error?e.message:"Invalid repository URL.");return;}
    const request=new AbortController();
    active.current=request;setLoading(true);
    try {
      const r=await fetch("/api/analyze",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({repoUrl:repository.url}),signal:request.signal});
      const d=await r.json();
      if(!r.ok)throw Error(typeof d?.error==="string"?d.error:"Could not load issues");
      const verified=issueResults(d,repository.repository);
      if(active.current===request)setResults(verified);
    } catch(e) {
      if(active.current===request&&!request.signal.aborted)setError(e instanceof Error?e.message:"Could not load issues");
    } finally {
      if(active.current===request){active.current=null;setLoading(false);}
    }
  }
  return <div className="shell">
    <nav className="nav"><Link href="/dashboard" className="brand"><span className="logo">R</span>RepoPilot</Link><span className="pill">Issue intelligence</span></nav>
    <main className="workspace"><div className="content">
      <div className="eyebrow">ISSUE WORKFLOW</div><h1>Find → understand → fix.</h1>
      <p className="muted">Load a repository's recent open issues, then investigate a problem in the approval-gated agent.</p>
      <div className="toolbar"><input aria-label="GitHub repository URL" value={url} onChange={e=>changeUrl(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")load();}}/>
        <button className="btn" onClick={load} disabled={loading||!url.trim()}>{loading?"Loading…":"Load issues →"}</button></div>
      {error&&<div className="panel error" role="alert">{error}</div>}
      <div className="panel" aria-live="polite">
        {loading?<p className="muted">Loading issues…</p>:results?<>
          <p className="muted">Repository: {results.repository}</p>
          <div className="rowline"><span>Open issues returned</span><b>{results.issues.length}</b></div>
          <p className="muted">Recent returned issues only, not the entire repository issue count.</p>
          {results.issues.length>0&&<>
            <div className="issue-filters">
              <label>Search returned issues
                <input className="agentinput" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Title, label or #number"/>
              </label>
              <label>Filter by label
                <select className="agentinput" value={label} onChange={e=>setLabel(e.target.value)}>
                  <option value="">All labels</option>{labels.map(value=><option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <button className="btn ghost" onClick={resetFilters} disabled={!query&&!label}>Clear filters</button>
            </div>
            <p className="muted" role="status">Showing {visible.length} of {results.issues.length} returned issues</p>
          </>}
          {visible.length?visible.map(i=>
            <div key={i.number} className="rowline issue-handoff-row">
              <a className="issue" href={i.url} target="_blank" rel="noreferrer">
                <span>{`#${i.number} · ${i.title}${i.labels.length?" · "+i.labels.join(", "):""}`}</span> ↗
              </a>
              <Link className="btn ghost" href={issueHandoffHref(results.repository,i.number)} prefetch={false}
                aria-label={`Prepare agent for issue #${i.number}`}>Prepare agent</Link>
            </div>):<p className="muted">{results.issues.length?"No returned issues match these filters.":`No open issues returned for ${results.repository}.`}</p>}
        </>:<p className="muted">No current issue results. Load a repository to begin.</p>}
      </div>
      <div className="two"><div className="panel"><h3>Agent workspace</h3>
        <p className="muted">Use the AI Agent for evidence retrieval, diagnosis and an exact patch proposal. Prepare an issue to prefill its repository and number, then add reproduction details yourself. Nothing runs automatically. GitHub writes remain approval-gated.</p><Link className="btn" href="/dashboard/agent">Open AI Agent →</Link></div>
        <div className="panel"><h3>Safety</h3><div className="rowline"><span>Issue read</span><b className="good">ON</b></div><div className="rowline"><span>Repository write</span><b className="warn">APPROVAL</b></div></div></div>
    </div></main></div>;
}
