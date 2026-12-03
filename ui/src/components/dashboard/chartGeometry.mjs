// Original SVG geometry for report counts. No external chart runtime.
export function donutSegments(values) {
  const clean = values.map(v => Number.isFinite(v) && v > 0 ? v : 0);
  const total = clean.reduce((n,v)=>n+v,0);
  let offset = 0;
  return clean.map(value=>{
    const share = total ? value / total * 100 : 0;
    const segment = { share, offset, visible: share > 0 };
    offset += share;
    return segment;
  });
}
export function barScale(values) {
  const highest = Math.max(0,...values.filter(v=>Number.isFinite(v) && v>=0));
  const rough = Math.max(1,highest/4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1,2,5,10].find(v=>v*power>=rough)||10)*power;
  const max = Math.max(step,Math.ceil(highest/step)*step);
  return { max, ticks:Array.from({length:Math.round(max/step)+1},(_,i)=>i*step) };
}
