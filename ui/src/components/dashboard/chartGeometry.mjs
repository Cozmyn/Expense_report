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

// A small proportional visual separation between segments; no minimum-size
// inflation and no loss of the underlying exact counts/percentages.
export function donutArc(segment, count, radius = 116, cx = 160, cy = 160) {
  if (!segment.visible || segment.share <= 0) return '';
  const point = share => {
    const angle = (share / 100) * Math.PI * 2 - Math.PI / 2;
    return (cx + radius * Math.cos(angle)).toFixed(5) + ' ' + (cy + radius * Math.sin(angle)).toFixed(5);
  };
  if (segment.share >= 100 - 1e-10) {
    return 'M ' + point(0) + ' A ' + radius + ' ' + radius + ' 0 1 1 ' + point(50)
      + ' A ' + radius + ' ' + radius + ' 0 1 1 ' + point(100);
  }
  const gap = count > 1 ? Math.min(0.65, segment.share * 0.12) : 0;
  const start = segment.offset + gap / 2;
  const end = segment.offset + segment.share - gap / 2;
  return 'M ' + point(start) + ' A ' + radius + ' ' + radius + ' 0 ' + (end - start > 50 ? 1 : 0) + ' 1 ' + point(end);
}
