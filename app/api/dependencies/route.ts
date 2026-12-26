import { NextResponse } from "next/server";
import { InvalidRiskRepository, resolveRiskSnapshot } from "../risk-snapshot";
export async function POST(req:Request){
 try{
  const {repoUrl=""}=await req.json();
  const snapshot=await resolveRiskSnapshot(repoUrl);
  const names=["package.json","requirements.txt","pyproject.toml","go.mod","Cargo.toml","pom.xml"];
  const result:any[]=[];
  for(const name of names){const r=await snapshot.readFile(name);if(!r.ok)continue;const text=await r.text();let count=0;if(name==="package.json"){try{const x=JSON.parse(text);count=Object.keys({...x.dependencies,...x.devDependencies,...x.peerDependencies}).length}catch{}}else count=text.split("\n").filter(x=>x.trim()&&!x.trim().startsWith("#")).length;result.push({file:name,count,preview:text.slice(0,5000)})}
  return NextResponse.json({repository:snapshot.repository,branch:snapshot.branch,commitSha:snapshot.commitSha,manifests:result,totalDeclared:result.reduce((n,x)=>n+x.count,0)});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Dependency scan failed"},{status:e instanceof InvalidRiskRepository?400:500})}
}