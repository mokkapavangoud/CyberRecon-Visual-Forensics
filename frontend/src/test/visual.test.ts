import {expect, it} from "vitest";
import {findText,diffPixels} from "../visual/logic";
const testLine=(s:string)=>s.split(" ").map((word,i)=>["5","1","1","1","1",String(i+1),i*100,10,90,20,96,word].join("\t")).join("\n");
it("detects text in bounded regions and preserves the transcript",()=>{
  const text="sam@example.org +1 202 555 0148 192.0.2.42 @testname https://example.org C:\\Users\\Demo";
  const r=findText(testLine(text),1000,100);
  expect(r.text).toBe(text);
  expect(r.hits.map(h=>h.kind).sort()).toEqual(["Email","File path","IP address","Phone","Username","Web address"]);
  expect(r.hits.every(h=>h.x>=0 && h.y>=0 && h.x+h.w<=1 && h.y+h.h<=1)).toBe(true);
  expect(r.hits.find(h=>h.kind==="Phone")!.w).toBeGreaterThan(.3);
});
it("excludes invalid addresses and accepts valid geographic pairs",()=>{
  const r=findText(testLine("380.0.1.1 12.345,-89.432 98.456,201.000"),600,80);
  expect(r.hits.map(h=>h.kind)).toEqual(["Coordinates"]);
});
it("does not invent matches on an empty transcript",()=>{
  expect(findText("",500,100).hits).toHaveLength(0);
});
it("reports a true fraction and respects the selected threshold",()=>{
  const a=new Uint8ClampedArray([20,20,20,255,22,22,22,255]),b=new Uint8ClampedArray([21,19,20,255,22,77,22,255]);
  expect(diffPixels(a,b,30).percent).toBe(50);
  expect(diffPixels(a,b,60).percent).toBe(0);
  expect(()=>diffPixels(a,b.slice(0,4),30)).toThrow();
});
