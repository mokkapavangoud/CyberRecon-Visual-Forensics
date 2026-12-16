import { useEffect, useRef, useState } from "react";
import { Expand, Minus, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "../components/ui";

/** Force an MPO to use the browser's JPEG decoder. The uploaded bytes stay intact. */
export function previewBlob(file: File) {
  return /\.(mpo|jpe?g)$/i.test(file.name) || file.type === "image/mpo"
    ? file.slice(0, file.size, "image/jpeg") : file;
}

export function Preview({ file, compact = false }: { file: File; compact?: boolean }) {
  const [url, setUrl] = useState("");
  const [size, setSize] = useState("");
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const current = URL.createObjectURL(previewBlob(file));
    setUrl(current); setFailed(false); setSize(""); setZoom(1);
    return () => URL.revokeObjectURL(current);
  }, [file]);
  if (failed) return <p className="text-sm text-muted">Your browser cannot preview this image. You can still analyse the original file.</p>;
  if (!url) return null;
  return <div className="min-w-0 space-y-2">
    <button className="group relative block w-full cursor-zoom-in overflow-hidden rounded-lg border border-line bg-ink"
      type="button" aria-label="Expand image preview" onClick={() => { setZoom(1); modal.current?.showModal(); }}>
      <img alt={"Preview of " + file.name} src={url} className={compact ? "mx-auto max-h-72 w-full object-contain" : "mx-auto max-h-[44vh] w-full object-contain"}
        onLoad={e => setSize(e.currentTarget.naturalWidth + " × " + e.currentTarget.naturalHeight + " px")} onError={() => setFailed(true)} />
      <span className="absolute top-2 right-2 flex items-center gap-1 rounded-md bg-black/80 px-2 py-1 text-xs text-white group-hover:text-emerald"><Expand size={14}/> Expand</span>
    </button>
    <p className="text-xs text-muted">{size}{size && " · "}Click to zoom</p>
    <dialog ref={modal} className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-ink p-0 text-text backdrop:bg-black" aria-label="Full screen preview">
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <strong className="min-w-0 flex-1 truncate">{file.name}</strong>
          <Button size="sm" aria-label="Zoom out" disabled={zoom<=1} onClick={() => setZoom(z=>z-.5)}><Minus size={16}/></Button>
          <span className="w-12 text-center font-mono text-sm">{zoom*100}%</span>
          <Button size="sm" aria-label="Zoom in" disabled={zoom>=5} onClick={() => setZoom(z=>z+.5)}><Plus size={16}/></Button>
          <Button size="sm" aria-label="Fit image" onClick={() => setZoom(1)}><RotateCcw size={16}/> Fit</Button>
          <Button size="sm" aria-label="Close preview" onClick={() => modal.current?.close()}><X size={16}/></Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <img className="max-w-none object-contain" style={{width:zoom*100+"%",height:zoom*100+"%"}} alt="Enlarged photo" src={url}/>
        </div>
      </div>
    </dialog>
  </div>;
}
