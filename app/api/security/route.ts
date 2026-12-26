import { NextResponse } from "next/server";

import { isScannableSourcePath } from "./source-paths";

import { scanFiles } from "./scan-files";

export async function POST(req:Request){
 try{
  const {repoUrl=""}=await req.json();
  const m=String(repoUrl).match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)(?:[#?].*)?$/i);
  if(!m)return NextResponse.json({error:"Use a public GitHub repository URL."},{status:400});
  const owner=m[1],repo=m[2].replace(/\.git$/,""),h={headers:{Accept:"application/vnd.github+json","User-Agent":"RepoPilot"}};
  const meta=await fetch(`https://api.github.com/repos/${owner}/${repo}`,h); if(!meta.ok)throw Error("Repository could not be read.");
  const info=await meta.json(); const tr=await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`,h);
  if(!tr.ok)throw Error("Repository tree could not be read."); const tree=await tr.json();
  const files=(tree.tree||[]).filter((x:any)=>x.type==="blob"&&isScannableSourcePath(x.path));
  const coverage=await scanFiles(files, path => {
    const p=path.split("/").map(encodeURIComponent).join("/");
    return fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(info.default_branch)}/${p}`,h);
  });
  return NextResponse.json({repository:`${owner}/${repo}`,branch:info.default_branch,treeTruncated:tree.truncated===true,...coverage});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Security scan failed"},{status:500})}
}