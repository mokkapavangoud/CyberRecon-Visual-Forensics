import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDownToLine, Check, ChevronRight, FileDown, ImagePlus, LockKeyhole, QrCode, ScanLine, ShieldCheck, Square, Terminal, Trash2, X } from "lucide-react";
import { Button, Panel, Tabs, cx } from "../components/ui";
import { download, errMsg } from "../lib/format";
import { useMode } from "../lib/mode";
import { ModulePage, PageHead } from "../pages/ModulePage";
import { example, inspect, png, readPicture, redact } from "./engine";
import type { Box, Hit, Reading } from "./logic";
import { Raster, Stage } from "./Stage";
import Compare from "./Compare";
import "./visual.css";

type Tab="scan"|"compare"|"website";
type Source={image:HTMLCanvasElement;name:string;demo:boolean};
type Run={controller:AbortController;timer:number};
const accept=".mpo,image/jpeg,image/png,image/webp";
const demoSource=()=>({image:example(),name:"Sample visitor pass",demo:true});
function Scan({demo}:{demo:boolean}){
  const [source,setSource]=useState<Source>();
  const [result,setResult]=useState<Reading>();
  const [status,setStatus]=useState({pct:0,label:"Ready"});
  const [picked,setPicked]=useState<Set<string>>(new Set());
  const [manual,setManual]=useState<Hit[]>([]);
  const [highlight,setHighlight]=useState("");
  const [masked,setMasked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [opening,setOpening]=useState(false);
  const [error,setError]=useState("");
  const [drag,setDrag]=useState(false);
  const [view,setView]=useState<"findings"|"text"|"map">("findings");
  const [group,setGroup]=useState("");
  const [sample]=useState(()=>demoSource());
  const input=useRef<HTMLInputElement>(null);
  const task=useRef<Run|null>(null);
  const serial=useRef(0),manualId=useRef(0);
  const hits=[...(result?.hits??[]),...manual];
  const selected=hits.filter(item=>picked.has(item.id));
  const groups=Array.from(new Set(hits.map(h=>h.kind)));
  function abort(){
    if(task.current){window.clearTimeout(task.current.timer); task.current.controller.abort(); task.current=null;}
  }
  useEffect(()=>()=>{abort();serial.current++;},[]);
  function clear(){
    abort();serial.current++;setSource(undefined);setOpening(false); setResult(undefined);setPicked(new Set());setManual([]);setGroup("");
    setBusy(false);setMasked(false);setStatus({pct:0,label:"Ready"});setError("");setView("findings");setHighlight("");
  }
  async function open(file:File){
    if(demo)return;
    clear();setOpening(true);
    const n=serial.current;
    try{
      const image=await readPicture(file);
      if(n===serial.current)setSource({image,name:file.name,demo:false});
    }catch(e){if(n===serial.current)setError(errMsg(e));}
    finally{if(n===serial.current)setOpening(false);}
  }
  useEffect(()=>{
    if(demo)return;
    const paste=(e:ClipboardEvent)=>{
      if(e.target instanceof Element && e.target.closest("input,textarea,[contenteditable]"))return;
      const f=e.clipboardData?.files[0];
      if(f?.type.startsWith("image/")){e.preventDefault();void open(f);}
    };
    window.addEventListener("paste",paste);
    return ()=>window.removeEventListener("paste",paste);
  },[demo]);
  async function start(s:Source) {
    abort();setError("");setBusy(true);setMasked(false);setView("findings");setGroup("");
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{abort();setBusy(false);setError("Scan timed out. Try a smaller crop.");setStatus({pct:0,label:"Stopped"});},120000);
    task.current={controller,timer};
    try{
      const reading=await inspect(s.image,controller.signal,(pct,label)=>{if(!controller.signal.aborted)setStatus({pct,label});});
      if(controller.signal.aborted)return;
      setResult(reading);setPicked(new Set([...reading.hits.map(h=>h.id),...manual.filter(h=>picked.has(h.id)).map(h=>h.id)]));
      setStatus({pct:100,label:"Scan complete"});
    }catch(e){
      if(!controller.signal.aborted){setError("Could not complete local OCR. "+errMsg(e).slice(0,200));setStatus({pct:0,label:"Stopped"});}
    }finally{
      clearTimeout(timer);if(!controller.signal.aborted){task.current=null;setBusy(false);}
    }
  }
  function toggle(id:string){
    setPicked(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});
  }
  function add(box:Box){
    const id="m"+(++manualId.current);
    setManual(m=>[...m,{...box,id,kind:"Manual mask",value:"Region "+manualId.current}]);
    setPicked(old=>new Set([...old,id]));setGroup("");setView("findings");
  }
  async function save(){
    if(!source || !selected.length)return;
    try{download(await png(redact(source.image,selected)),"redacted.png");}
    catch(e){setError(errMsg(e));}
  }
  function summary(){
    if(!source || !result)return;
    const counts=groups.map(k=>({category:k,regions:hits.filter(h=>h.kind===k).length,masked:hits.filter(h=>h.kind===k && picked.has(h.id)).length}));
    const data={source:source.demo?"Fictional sample":"User image",generated_utc:new Date().toISOString(),width:source.image.width,height:source.image.height,words:result.words,qr_scan:result.qrError?"unavailable":"complete",review_limit:result.limited,counts,notes:"Only counts are included. Check all selected regions by eye before sharing a redacted PNG."};
    download(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),"privacy-summary.json");
  }
  const listed=hits.filter(h=> !group || group===h.kind);
  return <div className="space-y-4" onDragOver={e=>{if(!demo){e.preventDefault();setDrag(true);}}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))setDrag(false);}} onDrop={e=>{e.preventDefault();setDrag(false);const f=e.dataTransfer.files[0];if(f && !demo)void open(f);}}>
    <input hidden type="file" ref={input} aria-label="Upload screenshot" accept={accept} disabled={demo} onChange={e=>{const f=e.target.files?.[0];if(f)void open(f);e.target.value="";}}/>
    {error && <p className="rounded-lg border border-rose/50 bg-rose/5 p-3 text-sm text-rose" role="alert">{error}</p>}
    {!source ? <>
      <div className="grid gap-4 lg:grid-cols-[1.12fr_1fr]">
        <div className={cx("cr-grid flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center",drag?"border-emerald":"border-line-strong")}>
          <div className="mb-5 rounded-2xl border border-emerald/30 bg-emerald/10 p-4 text-emerald"><ImagePlus size={32}/></div>
          <h2 className="text-2xl">{demo?"Explore the sample":opening?"Opening image…":"Drop a screenshot or photo"}</h2>
          <p className="mt-2 mb-5 text-sm text-muted">{demo?"Exit demo mode to use your own image.":"JPEG, MPO, PNG or WebP · up to 24 MB"}</p>
          {!demo?<><Button variant="primary" onClick={()=>input.current?.click()} disabled={opening}>Choose image</Button><p className="mt-3 text-sm text-muted">or paste with <kbd className="rounded border border-line-strong bg-ink px-2 py-1 text-xs">Ctrl + V</kbd></p></>:<p className="text-sm text-muted">The sample contains fictional information only.</p>}
        </div>
        <Panel title="Try a visitor pass" action={<span className="text-xs font-semibold tracking-wider text-amber">SAMPLE</span>}>
          <div className="mx-auto max-w-[360px] overflow-hidden rounded-lg"><Raster image={sample.image}/></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[210px] text-sm text-muted">Find private details in an image with no EXIF tags.</p>
            <Button onClick={()=>{clear();setSource(sample);void start(sample);}} disabled={opening}><ScanLine size={16}/>Scan sample</Button>
          </div>
        </Panel>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[[ScanLine,"Read text","Inspect English text and review possible matches."],[QrCode,"Decode QR codes","View the contents as text. Links stay closed."],[ShieldCheck,"Redact a copy","Cover sensitive details with solid black masks."]].map(([Icon,title,note])=>{
          const I=Icon as typeof ScanLine;
          return <div key={String(title)} className="rounded-xl border border-line bg-panel p-4"><I size={20} className="mb-3 text-emerald"/><h3 className="text-base">{String(title)}</h3><p className="mt-1 text-sm text-muted">{String(note)}</p></div>;
        })}
      </div>
    </> : <>
      <div className={cx("flex flex-wrap items-center gap-3 rounded-xl border bg-panel px-4 py-3",drag?"border-emerald":"border-line")}>
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{source.name}</p><p className="text-xs text-muted">{source.image.width} × {source.image.height} px{source.demo && " · Fictional sample"}</p></div>
        {busy?<Button size="sm" onClick={()=>{abort();setBusy(false);setStatus({pct:0,label:"Cancelled"});}}>Cancel scan</Button>:
          !result && <Button variant="primary" onClick={()=>void start(source)}><ScanLine size={17}/>Scan image</Button>}
        {result && <Button size="sm" onClick={summary}><FileDown size={15}/>Save counts</Button>}
        <Button size="sm" variant="ghost" onClick={clear}><X size={16}/>Clear</Button>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="min-w-0 space-y-3">
          <Panel pad={false} className="overflow-hidden">
            <Stage image={source.image} hits={hits} picked={picked} onToggle={toggle} onAdd={add} active={highlight} onHighlight={setHighlight} busy={busy} masked={masked} onMasked={setMasked}/>
          </Panel>
          <div className="rounded-xl border border-line bg-ink p-4 font-mono text-[12px]">
            <div className="flex items-center gap-2 text-emerald" role="status"><Terminal size={16}/>{status.label} {busy && status.pct+"%"}</div>
            {busy && <progress aria-label="Scan progress" className="mt-3 h-1 w-full accent-emerald" value={status.pct} max={100}/>}
            {result?<div className="mt-2 space-y-1 text-muted"><p>{result.words} words · {result.qrError?"QR check unavailable":result.qrCount+(result.qrCount===1?" QR code":" QR codes")} · {result.hits.length} matches</p>
              <p>{result.words>0?"Mean OCR confidence "+result.confidence+"% · Verify the text by eye.":"No readable English text found."}</p></div>:
              <p className="mt-1 text-muted">Local image loaded · Only visible pixels are checked.</p>}
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          <Panel pad={false} className="overflow-hidden">
            <Tabs value={view} onChange={setView} tabs={[{id:"findings",label:"Findings",count:hits.length},{id:"text",label:"Text"},{id:"map",label:"Map"}]}/>
            {view==="text" ? <div className="p-4">
              <p className="mb-2 text-xs text-muted">Raw OCR text may contain private information and mistakes.</p>
              <pre className="max-h-96 overflow-auto font-mono text-sm break-words whitespace-pre-wrap">{masked?"Return to Review boxes to read the text.":result?.text || (result?"No readable text.":"Scan an image first.")}</pre>
            </div>:view==="map" ? <div className="p-4">
              <p className="mb-3 text-xs text-muted">Select a category to review its regions.</p>
              <div className="inline-flex items-center gap-2 rounded-md border border-emerald/40 bg-emerald/10 px-3 py-2 text-sm"><ScanLine size={15}/>Source image</div>
              {groups.map(k=><div key={k} className="ml-4 flex items-end border-l border-line-strong pt-2"><div className="mb-5 h-px w-5 bg-line-strong"/><button className="flex min-h-10 flex-1 items-center justify-between rounded-lg border border-line bg-raised px-3 text-left text-sm hover:border-emerald" onClick={()=>{setGroup(k);setView("findings");}}>{k}<span className="flex items-center gap-2 text-emerald">{hits.filter(h=>h.kind===k).length}<ChevronRight size={14}/></span></button></div>)}
              {!hits.length && <p className="mt-3 text-xs text-muted">No regions to map yet.</p>}
            </div> : <>
              {!hits.length?<div className="space-y-3 p-5">
                <ScanLine className="text-emerald" size={24}/>
                <h3 className="text-lg">{result?"No pattern matches":busy?"Scanning pixels":"Ready to review"}</h3>
                <p className="text-sm text-muted">{result?"Check the Text tab and look for other details yourself. A blank list does not guarantee privacy.":"Look for email, phone, IP address, file path, username, URL, coordinate and QR patterns."}</p>
              </div>:<>
                <div className="flex items-center justify-between border-b border-line px-3 py-2 text-sm">
                  <span className="text-muted">{selected.length} selected</span>
                  <button className="font-medium text-emerald" onClick={()=>{setPicked(new Set(selected.length===hits.length?[]:hits.map(h=>h.id)));setMasked(false);}}>{selected.length===hits.length?"Deselect all":"Select all"}</button>
                </div>
                {group && <button className="flex items-center gap-2 px-4 py-2 text-sm text-cyan" onClick={()=>setGroup("")}>{group} <X size={14}/></button>}
                <div className="max-h-[45vh] divide-y divide-line overflow-auto">
                  {listed.map(h=><div key={h.id} className={cx("flex items-center",highlight===h.id && "bg-cyan/10")} onMouseEnter={()=>setHighlight(h.id)} onMouseLeave={()=>setHighlight("")}>
                    <button className="flex min-w-0 flex-1 items-start gap-3 p-3 text-left hover:bg-raised" role="checkbox" aria-checked={picked.has(h.id)} onClick={()=>toggle(h.id)}>
                      {picked.has(h.id)?<Check className="mt-0.5 shrink-0 rounded bg-emerald p-0.5 text-ink" size={17}/>:<Square size={17} className="mt-0.5 shrink-0 text-muted"/>}
                      <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 text-sm font-medium">{h.kind}{h.confidence!=null && <span className="text-xs text-muted">{h.confidence}% OCR</span>}</span>
                        <span className="mt-1 block font-mono text-[12px] break-all whitespace-pre-wrap text-muted">{masked && picked.has(h.id)?"Covered":h.value}</span></span>
                    </button>
                    {h.kind==="Manual mask"&&<Button variant="ghost" size="sm" aria-label="Delete manual mask" onClick={()=>{setManual(m=>m.filter(x=>x.id!==h.id));if(picked.has(h.id))toggle(h.id);setGroup("");}}><Trash2 size={15}/></Button>}
                  </div>)}
                </div>
              </>}
            </>}
            {result?.limited && <p className="p-3 text-xs text-amber">This scan reached the display limit. Check the remaining text manually.</p>}
          </Panel>
          <Button variant="primary" className="w-full" disabled={busy||!selected.length} onClick={()=>void save()}><ArrowDownToLine size={17}/>Download redacted PNG</Button>
          <p className="text-xs text-muted">Review every region. OCR may miss details or select too much. Only selected boxes are covered in the new PNG. The original stays unchanged.</p>
        </div>
      </div>
    </>}
    <p className="flex items-start gap-2 text-xs text-muted"><LockKeyhole className="shrink-0 text-emerald" size={15}/>Processing stays in this browser. These uploads and results are not saved to History. Clear or leave the tab to remove them.</p>
  </div>;
}

export default function Screenshots(){
  const [params]=useSearchParams();
  const {mode}=useMode();
  const target=params.get("target");
  const [tab,setTab]=useState<Tab>(target?"website":"scan");
  useEffect(()=>{if(target)setTab("website");},[target]);
  return <div className="space-y-5">
    <PageHead title="Screenshots" lede="Review what an image reveals, compare two versions or capture a website."/>
    <Tabs<Tab> tabs={[{id:"scan",label:"Visual intelligence"},{id:"compare",label:"Compare"},{id:"website",label:"Website capture"}]} value={tab} onChange={setTab}/>
    {tab==="scan"?<Scan key={mode} demo={mode==="demo"}/>:tab==="compare"?<Compare key={mode} demo={mode==="demo"}/>:<ModulePage module="screenshot"/>}
  </div>;
}
