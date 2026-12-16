import { previewBlob } from "./Preview";
import { findText, padded, type Hit, type Reading, type Box } from "./logic";
import { qr } from "./sampleQR";

type Pixels = HTMLCanvasElement;
interface OCRWorker {
  setParameters(values:Record<string,string>):Promise<void>;
  recognize(image:Pixels,options:object,output:object):Promise<{data:{tsv:string}}>;
  terminate():Promise<unknown>;
}
type Engine={createWorker:(lang:string,mode:number,opts:object)=>Promise<OCRWorker>};
declare global { interface Window { Tesseract?:Engine } }
let pending:Promise<Engine>|undefined;
function loadEngine(){
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!pending) pending=new Promise<Engine>((ok,fail)=>{
    const el=document.createElement("script");
    el.src="/visual/tesseract.min.js";
    el.onload=()=>window.Tesseract ? ok(window.Tesseract) : fail(new Error("OCR did not load."));
    el.onerror=()=>{pending=undefined; fail(new Error("Local OCR files are missing. Check the installation and refresh."));};
    document.head.append(el);
  });
  return pending;
}
export function sheet(w:number,h:number) {
  const c=document.createElement("canvas"); c.width=w;c.height=h;
  const ctx=c.getContext("2d",{willReadFrequently:true});
  if(!ctx) throw new Error("Canvas is unavailable in this browser.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);return ctx;
}
export async function readPicture(file:File):Promise<Pixels>{
  if(file.size>24*1024*1024) throw new Error("Select an image under 24 MB.");
  const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const bits=String.fromCharCode(...head);
  if(!((head[0]===255 && head[1]===216 && head[2]===255)||bits.startsWith("\x89PNG\r\n\x1a\n")||(bits.startsWith("RIFF") && bits.slice(8)==="WEBP")))
    throw new Error("Choose a JPEG, MPO, PNG or WebP image.");
  const url=URL.createObjectURL(previewBlob(file));
  try{
    const img=new Image(); img.src=url;
    try {await img.decode();} catch {throw new Error("Cannot open this picture. Try the original JPEG or PNG.");}
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w || !h || w*h>50000000 || Math.max(w,h)>16000) throw new Error("Use an image up to 50 megapixels and 16,000 pixels on each side.");
    const ctx=sheet(w,h);ctx.drawImage(img,0,0);return ctx.canvas;
  } finally {URL.revokeObjectURL(url);}
}
export function png(canvas:Pixels):Promise<Blob>{
  return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Could not create this PNG.")),"image/png"));
}
export function redact(src:Pixels,hits:Box[]){
  const ctx=sheet(src.width,src.height);
  ctx.drawImage(src,0,0);
  ctx.fillStyle="#000";
  for(const box of hits) {
    const x=Math.floor(box.x*src.width), y=Math.floor(box.y*src.height);
    ctx.fillRect(x,y,Math.ceil((box.x+box.w)*src.width)-x,Math.ceil((box.y+box.h)*src.height)-y);
  }
  return ctx.canvas;
}

function readCodes(image:ImageData,signal:AbortSignal):Promise<Hit[]>{
  return new Promise((resolve,reject)=>{
    const worker=new Worker("/visual/qr-worker.js");
    const {width,height,data}=image;
    const stop=()=>{worker.terminate();clearTimeout(timer);signal.removeEventListener("abort",stop);reject(new Error("QR scanner unavailable."));};
    const timer=setTimeout(stop,20000);
    worker.onerror=stop;
    signal.addEventListener("abort",stop,{once:true});
    worker.onmessage=e=>{
      clearTimeout(timer);worker.terminate();signal.removeEventListener("abort",stop);
      const codes:(Box & {value:string})[]=e.data;
      resolve(codes.map(({x,y,w,h,value},i)=>({...padded({x:x/width,y:y/height,w:w/width,h:h/height},.003,.003),value,id:"qr"+i,kind:"QR code"})));
    };
    worker.postMessage({pixels:data,width,height},[data.buffer]);
  });
}
export async function inspect(src:Pixels,signal:AbortSignal,progress:(pct:number,status:string)=>void): Promise<Reading> {
  let worker:OCRWorker|undefined;
  const stop=()=>{void worker?.terminate();worker=undefined;};
  signal.addEventListener("abort",stop,{once:true});
  try {
    progress(3,"Preparing pixels");
    const scale=Math.min(2,3000/Math.max(src.width,src.height),Math.sqrt(4300000/(src.width*src.height)));
    const w=Math.max(1,Math.round(src.width*scale)),h=Math.max(1,Math.round(src.height*scale));
    const ctx=sheet(w,h);ctx.drawImage(src,0,0,w,h);
    let qrError=false;
    progress(9,"Looking for QR codes");
    const codes=await readCodes(ctx.getImageData(0,0,w,h),signal).catch(()=>{qrError=true;return [] as Hit[];});
    signal.throwIfAborted();
    for (const box of codes) {ctx.fillStyle="#fff";ctx.fillRect(box.x*w,box.y*h,box.w*w,box.h*h);}
    const img=ctx.getImageData(0,0,w,h),data=img.data;
    let avg=0;
    for(let i=0;i<data.length;i+=4)avg+=data[i]*.299+data[i+1]*.587+data[i+2]*.114;
    const dark=avg/(w*h)<110;
    for(let i=0;i<data.length;i+=4){
      const g=data[i]*.299+data[i+1]*.587+data[i+2]*.114;
      data[i]=data[i+1]=data[i+2]=((dark?255-g:g)-128)*1.26+128;
    }
    ctx.putImageData(img,0,0);
    progress(20,"Loading the local English reader");
    const engine=await loadEngine();
    signal.throwIfAborted();
    const root=location.origin+"/visual";
    worker=await engine.createWorker("eng",1,{
      workerPath:root+"/worker.min.js",corePath:root+"/tesseract-core-lstm.wasm.js",
      langPath:root,workerBlobURL:false,cacheMethod:"none",gzip:false,
      logger:({status,progress:p}:{status:string;progress:number})=>{
        if(!signal.aborted && status==="recognizing text")progress(35+Math.round(60*p),"Reading visible text");
      },errorHandler:()=>{}
    });
    signal.throwIfAborted();
    await worker.setParameters({tessedit_pageseg_mode:"11",user_defined_dpi:"240"});
    signal.throwIfAborted();
    progress(35,"Reading visible text");
    const result=await worker.recognize(ctx.canvas,{}, {tsv:true,text:false});
    signal.throwIfAborted();
    progress(97,"Matching visible details");
    const findings=findText(result.data.tsv || "",w,h);
    return {...findings,hits:[...findings.hits,...codes],qrCount:codes.length,qrError};
  } finally {stop();signal.removeEventListener("abort",stop);}
}

// The demo is an actual raster document. It uses the same OCR and QR paths as user files.
export function example(changed=false):Pixels {
  const c=sheet(1240,756);
  const label=(s:string,x:number,y:number,size:number,color="#15283b",bold=false)=>{
    c.fillStyle=color;c.font=(bold?"bold ":"")+size+"px Arial, sans-serif";c.fillText(s,x,y);
  };
  c.fillStyle="#15283b";c.fillRect(0,0,1240,128);
  label("NORTHLINE",60,82,42,"#ffffff",true);
  label("DEMO  /  VISITOR PASS",782,80,31,"#adf2d7",true);
  label(changed?"Avery Morgan":"Sam Rivera",60,228,58,"#132d41",true);
  label("Guest access",62,283,32,"#496679");
  c.fillStyle="#d2dfe5";c.fillRect(60,325,1120,2);
  const fields=[["Email",changed?"avery@example.org":"sam@example.org"],["Phone","+1 202 555 0148"],["Device","192.0.2.42"],["Username","@northline"]];
  fields.forEach(([key,value],i)=>{const y=401+75*i;label(key,60,y,31,"#4f697e",true);label(value,298,y,36);});
  c.fillStyle="#111";
  qr.forEach((row,y)=>Array.from(row).forEach((bit,x)=>{if(bit==="1")c.fillRect(890+x*10,370+y*10,10,10);}));
  label("Check-in code",900,660,31,"#496679");
  c.fillStyle="#edf4f5";c.fillRect(0,692,1240,64);
  label("Fictional sample    /    For privacy training only",60,734,24,"#4c6474");
  return c.canvas;
}
