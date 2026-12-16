import { useMemo, useState } from "react";
import { ArrowDownToLine, ImagePlus, Replace, Trash2 } from "lucide-react";
import { Button, Notice, Panel, Tabs } from "../components/ui";
import { download, errMsg } from "../lib/format";
import { diffPixels } from "./logic";
import { example, png, readPicture, sheet } from "./engine";
import { Raster } from "./Stage";

type Picture={image:HTMLCanvasElement;name:string};
const limits=12000000;
function Slot({name,picture,change,report,demo}:{name:string;picture?:Picture;change:(p?:Picture)=>void;report:(s:string)=>void;demo:boolean}){
  const [loading,setLoading]=useState(false);
  async function open(file?:File) {
    if(!file)return;
    setLoading(true);report("");
    try{
      const image=await readPicture(file);
      if(image.width*image.height>limits)throw new Error("Use two screenshots up to 12 megapixels each.");
      change({image,name:file.name});
    }catch(err){report(errMsg(err));}finally{setLoading(false);}
  }
  return <Panel title={name} className="min-w-0" action={picture && <Button variant="ghost" size="sm" aria-label={"Remove "+name} onClick={()=>change()}><Trash2 size={15}/></Button>}>
    {picture && <><div className="max-h-72 overflow-auto rounded-md"><Raster image={picture.image}/></div>
      <p className="my-2 truncate text-xs text-muted">{picture.name} · {picture.image.width} × {picture.image.height}</p></>}
    {!demo && <label className="relative flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-canvas p-4 text-sm hover:border-emerald focus-within:ring-2 focus-within:ring-emerald">
      {picture?<Replace size={16}/>:<ImagePlus size={18}/>}{loading?"Opening…":picture?"Replace image":"Choose "+name.toLowerCase()+" image"}
      <input type="file" disabled={loading} className="sr-only" accept=".mpo,image/jpeg,image/png,image/webp" aria-label={name+" screenshot"} onChange={e=>{void open(e.target.files?.[0]);e.target.value="";}}/>
    </label>}
  </Panel>;
}
export default function Compare({demo}:{demo:boolean}){
  const [a,setA]=useState<Picture>();
  const [b,setB]=useState<Picture>();
  const [threshold,setThreshold]=useState<"10"|"30"|"60">("30");
  const [error,setError]=useState("");
  const mismatch=a&&b&&(a.image.width!==b.image.width || a.image.height!==b.image.height);
  const diff=useMemo(()=>{
    if(!a || !b || mismatch)return;
    const {width:w,height:h}=a.image;
    const data=(p:Picture)=>p.image.getContext("2d")!.getImageData(0,0,w,h).data;
    const {result,percent,count}=diffPixels(data(a),data(b),Number(threshold));
    const dest=sheet(w,h);dest.putImageData(new ImageData(result,w,h),0,0);
    return {canvas:dest.canvas,percent,count};
  },[a,b,mismatch,threshold]);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-xl text-sm text-muted">Select two same-size screenshots to highlight changed pixels. Use matching zoom and scroll positions for the most useful comparison.</p>
      <Button onClick={()=>{setA({image:example(),name:"Sample A"});setB({image:example(true),name:"Sample B"});setError("");}}>Try sample pair</Button>
    </div>
    <div className="grid gap-4 sm:grid-cols-2"><Slot name="Before" picture={a} change={setA} report={setError} demo={demo}/><Slot name="After" picture={b} change={setB} report={setError} demo={demo}/></div>
    {error && <p className="text-rose" role="alert">{error}</p>}
    {mismatch && <Notice tone="warn" title="Image dimensions differ">Choose a matching pair. Stretching an image would create false differences.</Notice>}
    {diff && <Panel title="Visual changes" action={<Button size="sm" onClick={async ()=>{try{download(await png(diff.canvas),"changes.png");}catch(e){setError(errMsg(e));}}}><ArrowDownToLine size={15}/>Save comparison</Button>}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><strong className="text-xl text-rose">{diff.percent>0&&diff.percent<.01?"<0.01":diff.percent.toFixed(2)}% changed</strong><p className="text-sm text-muted">{diff.count.toLocaleString()} pixels marked in pink</p></div>
        <Tabs value={threshold} onChange={setThreshold} tabs={[{id:"10",label:"Sensitive"},{id:"30",label:"Balanced"},{id:"60",label:"Large changes"}]}/>
      </div>
      <div className="max-h-[55vh] overflow-auto"><Raster image={diff.canvas}/></div>
      <p className="mt-2 text-xs text-muted">A pixel counts when a red, green or blue channel changes by more than {threshold} out of 255. Compression and layout changes can affect this result. The comparison can expose original content.</p>
    </Panel>}
  </div>;
}
