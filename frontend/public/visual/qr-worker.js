// Decode only the pixels supplied by the user. QR contents are never navigated to.
importScripts("./jsQR.js");
self.onmessage = ({data:{pixels,width,height}}) => {
  const hits = [];
  for(let i=0;i<5;i++){
    const code = jsQR(pixels,width,height,{inversionAttempts:"attemptBoth"});
    if(!code) break;
    const points = ["topLeftCorner","topRightCorner","bottomLeftCorner","bottomRightCorner"].map(k=>code.location[k]);
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    const x=Math.max(0,Math.floor(Math.min(...xs))-3),y=Math.max(0,Math.floor(Math.min(...ys))-3);
    const r=Math.min(width,Math.ceil(Math.max(...xs))+3),b=Math.min(height,Math.ceil(Math.max(...ys))+3);
    if (r<=x || b<=y) break;
    hits.push({x,y,w:r-x,h:b-y,value:code.data.slice(0,2048)||"Binary QR payload"});
    for(let row=y;row<b;row++) pixels.fill(255,(row*width+x)*4,(row*width+r)*4);
  }
  self.postMessage(hits);
};
