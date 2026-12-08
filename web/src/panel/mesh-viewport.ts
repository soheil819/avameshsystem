type MeshViewportNode = {x:number;y:number;label:string;host:string;meshIp:string};

/** Include the node art, the widest caption and some breathing room at the fitted zoom. */
export function meshViewport(width:number,height:number,nodes:MeshViewportNode[],zoom:number): [number,number,number,number] {
  let left=0, right=width, top=0, bottom=height;
  for (const {x,y,label,host,meshIp} of nodes) {
    // Conservative half-widths for the SVG text styles (the labels are center anchored).
    const halfWidth=Math.max(100,Array.from(label).length*11,Array.from(host).length*9,Array.from(meshIp).length*9);
    left=Math.min(left,x-halfWidth-28);
    right=Math.max(right,x+halfWidth+28);
    top=Math.min(top,y-148);
    bottom=Math.max(bottom,y+105);
  }
  const fittedWidth=right-left,fittedHeight=bottom-top;
  const scale=Number.isFinite(zoom)?Math.max(.55,Math.min(1.4,zoom)):1;
  const viewWidth=fittedWidth/scale,viewHeight=fittedHeight/scale;
  return [left+(fittedWidth-viewWidth)/2,top+(fittedHeight-viewHeight)/2,viewWidth,viewHeight];
}
