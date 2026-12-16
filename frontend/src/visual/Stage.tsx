import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Minus, Plus, RotateCcw, SquareDashed, Eye, ScanLine } from "lucide-react";
import { Button, cx } from "../components/ui";
import type { Box, Hit } from "./logic";

export function Raster({ image }: { image: HTMLCanvasElement }) {
  const host=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!host.current) return;
    image.style.display="block"; image.style.width="100%"; image.style.height="auto";
    host.current.replaceChildren(image);
    return ()=>{image.remove();};
  },[image]);
  return <div ref={host} className="w-full"/>;
}

const place=({x,y,w,h}:Box)=>({top:y*100+"%",left:x*100+"%",width:w*100+"%",height:h*100+"%"});
function point(event:PointerEvent<HTMLDivElement>){
  const rect=event.currentTarget.getBoundingClientRect();
  const bound=(v:number)=>Math.max(0,Math.min(1,v));
  return {x:bound((event.clientX-rect.left)/rect.width),y:bound((event.clientY-rect.top)/rect.height)};
}

export function Stage({image,hits,picked,onToggle,onAdd,active,onHighlight,busy,masked,onMasked}:{
  image:HTMLCanvasElement; hits:Hit[]; picked:Set<string>; onToggle:(id:string)=>void; onAdd:(b:Box)=>void;
  active:string; onHighlight:(id:string)=>void; busy:boolean; masked:boolean; onMasked:(m:boolean)=>void;
}) {
  const [zoom,setZoom]=useState(1);
  const [draw,setDraw]=useState(false);
  const anchor=useRef<{x:number;y:number} | null>(null);
  const [box,setBox]=useState<Box|null>(null);
  function move(e:PointerEvent<HTMLDivElement>) {
    if(!anchor.current)return;
    const {x,y}=point(e), a=anchor.current;
    setBox({x:Math.min(a.x,x),y:Math.min(a.y,y),w:Math.abs(a.x-x),h:Math.abs(a.y-y)});
  }
  function finish() {
    if(box && box.w*image.width>2 && box.h*image.height>2) onAdd(box);
    anchor.current=null;setBox(null);setDraw(false);
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
      <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" title="Zoom out" disabled={zoom<=1} onClick={()=>setZoom(zoom-.5)}><Minus size={15}/></Button>
        <button className="inline-flex items-center gap-1 font-mono text-xs text-muted" aria-label="Reset zoom" onClick={()=>setZoom(1)}>{zoom*100}% <RotateCcw size={12}/></button>
        <Button size="sm" variant="ghost" title="Zoom in" disabled={zoom>=5} onClick={()=>setZoom(zoom+.5)}><Plus size={15}/></Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} aria-pressed={draw} variant={draw?"primary":"secondary"} onClick={()=>{setDraw(!draw);onMasked(false);}}><SquareDashed size={16}/>{draw?"Cancel drawing":"Draw mask"}</Button>
        <Button size="sm" aria-pressed={masked} disabled={!picked.size && !masked} onClick={()=>{setDraw(false);onMasked(!masked);}}>{masked?<ScanLine size={16}/>:<Eye size={16}/>}{masked?"Review boxes":"Preview masks"}</Button>
      </div>
    </div>
    <div className="max-h-[62vh] overflow-auto bg-ink p-3" style={{backgroundImage:"radial-gradient(#25332d 1px, transparent 1px)",backgroundSize:"15px 15px"}}>
      <div className="mx-auto" style={{width:zoom*100+"%",maxWidth:(zoom*55*image.width/image.height)+"vh"}}>
        <div className={cx("relative w-full select-none",draw && "touch-none cursor-crosshair")} role="group" aria-label="Image and findings"
          onPointerDown={e=>{if(!draw||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);anchor.current=point(e);}}
          onPointerMove={move} onPointerUp={()=>{if(anchor.current)finish();}} onPointerCancel={()=>{anchor.current=null;setBox(null);}}>
          <Raster image={image}/>
          {hits.map((hit,i)=>masked ? picked.has(hit.id) && <div aria-hidden key={hit.id} className="pointer-events-none absolute bg-black" style={place(hit)}/> :
            <button key={hit.id} type="button" aria-label={"Region "+(i+1)+" · "+hit.kind} aria-pressed={picked.has(hit.id)}
              disabled={draw} onClick={()=>onToggle(hit.id)} onMouseEnter={()=>onHighlight(hit.id)} onMouseLeave={()=>onHighlight("")}
              className={cx("absolute rounded-[2px] border-2",draw?"pointer-events-none":"cursor-pointer",
                active===hit.id?"z-10 border-cyan bg-cyan/25 ring-2 ring-black/70":picked.has(hit.id)?"border-[#d63742] bg-rose/15":"border-dashed border-[#a66c10]")}
              style={place(hit)}><span className="sr-only">{hit.kind}</span></button>)}
          {box && <div className="pointer-events-none absolute border-2 border-emerald bg-black/60" style={place(box)}/>}
          {busy && <div className="cr-scanline pointer-events-none absolute inset-x-0 h-0.5 bg-emerald" />}
        </div>
      </div>
    </div>
    <p className="border-t border-line px-4 py-3 text-xs text-muted">{draw?"Drag across the part of the image you want to hide.":masked?"Black rectangles show what will be covered in the PNG. Review the rest of the image before sharing.":hits.length?"Red boxes are selected. Click a region to toggle it. Use Draw mask for anything the reader missed.":"Use Draw mask to cover a name, face or other visible detail by hand."}</p>
  </>;
}
