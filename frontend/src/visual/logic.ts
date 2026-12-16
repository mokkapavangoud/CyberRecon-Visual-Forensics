export type Box = { x:number; y:number; w:number; h:number };
export type Hit = Box & { id:string; kind:string; value:string; confidence?:number };
export type Reading = { hits:Hit[]; text:string; words:number; confidence:number; qrCount:number; limited:boolean; qrError:boolean };
type Word = Box & { word:string; score:number };
export function padded(box:Box, padX:number, padY:number):Box {
  const x=Math.max(0,box.x-padX), y=Math.max(0,box.y-padY);
  return {x,y,w:Math.min(1,box.x+box.w+padX)-x,h:Math.min(1,box.y+box.h+padY)-y};
}
const patterns:[string,RegExp][]=[
  ["Email", /[\w.+%-]+[ \t]*@[ \t]*[\w.-]+\.[a-z]{2,24}\b/gi],
  ["Web address", /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"']{3,260}/gi],
  ["File path", /(?:[a-z]:[\\/]|\/(?:Users|home|var|opt|mnt|etc)\/)[^\s"<>|]{2,240}/gi],
  ["IP address", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
  ["Coordinates", /[+-]?\d{1,2}\.\d{3,}\s*[,;]\s*[+-]?\d{1,3}\.\d{3,}/g],
  ["Phone", /(?:^|(?<=[^\w.]))(?:\+?\d{1,3}[- ]?)?(?:\(?\d{3}\)?[- ]?\d{3}[- ]?\d{4}|\d{5}[ -]?\d{5})(?![\w.])/g],
  ["Username", /(?:\b(?:user(?:[ _-]?name)?|login|handle)\s*[:=]\s*[\w.-]{2,64}|(?<![\w.])@[\w.]{3,40})/gi],
  ["Visible location label", /\b(?:GPS|Lat(?:itude)?|Lon(?:gitude)?|Location|Address)\s*[:=]\s*.{2,100}/gi],
];
export function findText(tsv:string, width:number, height:number) {
  const lines = new Map<string,Word[]>();
  let words=0,conf=0,limited=false;
  for (const row of tsv.split(/\r?\n/)) {
    const a=row.split("\t");
    if (a[0]!=="5" || !a[11]?.trim()) continue;
    const [x,y,w,h,score]=a.slice(6,11).map(Number);
    if (![x,y,w,h,score].every(Number.isFinite) || w<1 || h<1 || x<0 || y<0) continue;
    if (words>=15000) {limited=true; break;}
    const k=a.slice(1,5).join("-");
    if (!lines.has(k)) lines.set(k,[]);
    lines.get(k)!.push({x:x/width,y:y/height,w:w/width,h:h/height,score,word:a[11].trim()});
    words++; conf+=score;
  }
  const hits:Hit[]=[];
  const transcript:string[]=[];
  for (const words of lines.values()) {
    let line="";
    const positions=words.map(w=>{
      if (line.length) line+=" ";
      const start=line.length; line+=w.word;
      return {...w,start,end:line.length};
    });
    transcript.push(line);
    const ranges:[number,number][]=[];
    for(const [kind,re] of patterns) {
      for(const found of line.matchAll(re)) {
        const start=found.index!, end=start+found[0].length;
        const value=found[0].trim();
        if (ranges.some(([a,b])=>a<end && b>start)) continue;
        if (kind==="IP address" && value.split(".").some(p=>Number(p)>255)) continue;
        if (kind==="Coordinates") {
          const [a,b]=value.split(/[,;]/).map(Number);
          if (Math.abs(a)>90 || Math.abs(b)>180) continue;
        }
        if (hits.length>=300) {limited=true;break;}
        const use=positions.filter(w=>w.start<end && w.end>start);
        if (!use.length) continue;
        const x=Math.min(...use.map(w=>w.x)),y=Math.min(...use.map(w=>w.y));
        const w=Math.max(...use.map(w=>w.x+w.w))-x,h=Math.max(...use.map(w=>w.y+w.h))-y;
        hits.push({...padded({x,y,w,h},Math.max(3/width,h*height/width*.16),Math.max(3/height,h*.18)),
          kind,value,id:"t"+hits.length,confidence: Math.round(use.reduce((s,w)=>s+w.score,0)/use.length)});
        ranges.push([start,end]);
      }
    }
  }
  return {text:transcript.join("\n"),words,confidence:words?Math.round(conf/words):0,hits,limited};
}
export function diffPixels(a:Uint8ClampedArray,b:Uint8ClampedArray,limit:number){
  if(a.length!==b.length || a.length===0) throw new Error("Choose two images of the same dimensions.");
  const result=new Uint8ClampedArray(a.length);
  let count=0;
  for(let i=0;i<a.length;i+=4){
    const changed=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>limit;
    if(changed)count++;
    const grey=(b[i]*.3+b[i+1]*.59+b[i+2]*.11)*.42;
    result[i]=changed?255:grey;
    result[i+1]=changed?74:grey+9;
    result[i+2]=changed?103:grey+7;
    result[i+3]=255;
  }
  return {result,count,percent:count*400/a.length};
}
