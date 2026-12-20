'use strict';
const el = id => document.getElementById(id);
const signed = n => (n > 0 ? '+' : '') + n;
const node = (tag, value, name) => {
  const item = document.createElement(tag);
  if (name) item.className = name;
  if (value !== undefined) item.textContent = value;
  return item;
};

function status(kind, label, title, detail) {
  const box = el('status');
  box.dataset.kind = kind;
  box.replaceChildren(node('small',label), node('h2',title), node('p',detail));
}

function steps(edges) {
  return edges.map(e=>e.to+' − '+e.from+' ≤ '+e.limit+'   ('+e.source+')').join('\n') ||
    'Both jobs use the same clock.';
}

function draw(w, data) {
  const names = data.jobs.map(j=>j[0]);
  const start = Math.min(...w.jobs.map(j=>j[0]));
  const end = Math.max(...w.jobs.map(j=>j[1]));
  const pct = x => (x/(end-start)*100)+'%';
  el('duration').textContent = w.overlap+' ms overlap';
  el('lines').replaceChildren();
  w.jobs.forEach(([x,y],i)=>{
    const caption=node('div',undefined,'caption');
    caption.append(node('span',(i?'B / ':'A / ')+names[i]),node('span','['+x+', '+y+') ms'));
    const track=node('div',undefined,'track');
    const block=node('div',undefined,'block');
    block.style.left=pct(x-start);
    block.style.width=pct(y-x);
    track.append(block);
    const line=node('div',undefined,'row');
    line.append(caption,track);
    el('lines').append(line);
  });
  if(w.overlap){
    const mark=node('div',undefined,'mark');
    mark.style.left=pct(Math.max(...w.jobs.map(j=>j[0]))-start);
    mark.style.width=pct(w.overlap);
    el('lines').append(mark);
  }
}

function show(data, r) {
  const [lo,hi]=r.range;
  const overlap=r.collision;
  const summaries={
    always:['Certain','Both jobs ran at once.'],
    never:['Certain','The jobs stayed separate.'],
    ambiguous:['Ambiguous','Both outcomes fit the logs.']
  };
  if (r.verdict==='never') {
    const [[,a0,a1],[,b0,b1]]=data.jobs;
    const ab = b0+lo-a1;
    const gap = ab>=0 ? ab : a0-b1-hi;
    summaries.never[2]=gap===0?'The jobs can touch, but never overlap.':
      (ab>=0?'B starts at least '+gap+' ms after A ends.':'A starts at least '+gap+' ms after B ends.');
  } else if (r.verdict==='always') {
    const [min,max]=r.overlapMs;
    summaries.always[2]=min===max?'Every timeline has '+min+' ms of overlap.':
      'The jobs overlap for '+min+' to '+max+' ms across all feasible timelines.';
  } else {
    summaries.ambiguous[2]='Overlap ranges from 0 to '+r.overlapMs[1]+' ms. Both timelines below fit the same observations.';
  }
  status(r.verdict,...summaries[r.verdict]);
  const slider=el('shift');
  slider.min=lo;
  slider.max=hi;
  slider.disabled=lo===hi;
  el('min').textContent=signed(lo)+' ms';
  el('max').textContent=lo===hi?'Only feasible value':signed(hi)+' ms';
  el('switches').replaceChildren();
  const move=delta=>{
    const w=r.witness(delta);
    slider.value=delta;
    el('value').textContent=signed(delta)+' ms';
    draw(w,data);
    for(const button of el('switches').children)
      button.setAttribute('aria-pressed',Number(button.value)===delta);
    const corrections=Object.entries(w.corrections).map(([k,v])=>k+'  '+signed(v)+' ms');
    el('math').replaceChildren(
      node('p','Add these corrections to the original timestamps.'),
      node('pre',corrections.join('\n')),
      node('p','Each row bounds the difference between two corrections. @zero is fixed at 0. Add the limits along each path.'),
      node('p','Upper bound for B minus A'),node('pre',steps(r.evidence.upper)),
      node('p','Upper bound for A minus B'),node('pre',steps(r.evidence.lower)));
  };
  const [[,a0,a1],[,b0,b1]]=data.jobs;
  const raw=Math.max(0,Math.min(a1,b1)-Math.max(a0,b0));
  el('legend').textContent='The raw timestamps show '+raw+' ms of overlap. The slider sets B’s correction minus A’s.'+
    (overlap?' Overlap occurs from '+signed(overlap[0])+' to '+signed(overlap[1])+' ms, inclusive.':'');
  if (r.verdict==='ambiguous'){
    for(const hit of [true,false]){
      const w = r.examples.find(item=>Boolean(item.overlap)===hit);
      const button=node('button',hit?'Show overlap':'Show separation');
      button.value=w.delta;
      button.onclick=()=>move(w.delta);
      el('switches').append(button);
    }
  }
  slider.oninput=()=>move(Number(slider.value));
  move(r.examples.reduce((best,w)=>w.overlap>best.overlap?w:best).delta);
  el('result').hidden=false;
}

function reset(){
  el('result').hidden=true;
  el('invalid').replaceChildren();
  el('margin').replaceChildren();
  el('sensitivity').replaceChildren();
  el('detail').open=false;
}

function sensitivity(r){
  const section = el('sensitivity');
  section.replaceChildren();
  if (r.pivotal.length) {
    section.append(node('b','Which records matter?'));
    for (const item of r.pivotal) {
      section.append(node('div','Without '+item.source+', the verdict is '+item.without));
    }
  }
}

function renderMargin({ stress, verdict }) {
  const box = el('margin');
  const n = stress.firstChangeMs;
  if (n === null) {
    box.append(node('p', verdict === 'ambiguous' ?
      'Wider delay bounds still permit both outcomes.' :
      'Even allowing any nonnegative delay leaves this verdict unchanged.'));
    return;
  }
  const {before,after} = stress;
  const {corrections,jobs,overlap} = after.example;
  const panel = node('details');
  const title = node('summary','Delay bounds change the verdict at +'+n+' ms');
  const intro = node('p','Widen every delay interval by the same amount on each side. Keep delays nonnegative and clocks within their original bounds.');
  const grid = node('div',undefined,'pair');
  for (const [amount,result] of [[n-1,before],[n,after]]) {
    const cell = node('div');
    cell.append(node('small','+'+amount+' ms'),node('b',result.verdict));
    grid.append(cell);
  }
  const values = Object.entries(corrections).map(([id,v])=>id+'  '+signed(v)+' ms');
  const changed = after.changedLinks.map(link=>'links['+link.index+']   '+link.delay+
    ' ms   (was limited to '+link.original.join(' to ')+' ms)');
  const proof = before.conflict ? steps(before.conflict) :
    'B minus A ≤ '+before.range[1]+'\n'+steps(before.evidence.upper)+
    '\nA minus B ≤ '+(-before.range[0])+'\n'+steps(before.evidence.lower);
  panel.append(title,intro,grid,
    node('p','At +'+n+' ms the following timeline becomes possible. The original trace stays unchanged.'),
    node('pre','A  ['+jobs[0].join(', ')+') ms\nB  ['+jobs[1].join(', ')+') ms\n'+overlap+' ms overlap'),
    node('p','Delays outside the original bounds'),node('pre',changed.join('\n')),
    node('p','Clock corrections for this timeline'),node('pre',values.join('\n')),
    node('p','Proof at +'+(n-1)+' ms, one tick earlier'),node('pre',proof));
  box.append(panel);
}

function check(){
  reset();
  const raw=el('raw').value;
  try{
    const r=Witness.analyze(raw);
    sensitivity(r);
    renderMargin(r);
    if(r.verdict==='inconsistent'){
      const sum=r.conflict.reduce((s,e)=>s+e.limit,0);
      status('inconsistent','Inconsistent','No timeline fits these bounds.',
        'The corrections cancel around this loop. Its limits would require 0 ≤ '+sum+' ms.');
      el('invalid').append(node('pre',steps(r.conflict)),node('p','Check these records before drawing a conclusion.'));
    } else show(JSON.parse(raw),r);
  }catch(error){
    status('invalid','Invalid input','Check the trace.',error.message);
  }
}

function selectSample(index){
  el('replay').hidden=index!==samples.length;
  [...el('choices').children].forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
}

function loadTrace({clocks,jobs,links}) {
  const lines=items=>items.map(x=>'    '+JSON.stringify(x)).join(',\n');
  el('raw').value='{\n  "clocks": '+JSON.stringify(clocks)+',\n  "jobs": [\n'+
    lines(jobs)+'\n  ],\n  "links": [\n'+lines(links)+'\n  ]\n}';
  check();
}

function replay(cause, probe) {
  selectSample(samples.length);
  const row = recordings.find(r=>r.cause===cause && r.probe===probe);
  for (const id of ['work','response','short','delayed']) {
    el(id).setAttribute('aria-pressed',id===cause || id===probe);
  }
  for (const id of ['work','response']) el(id).onclick=()=>replay(id,probe);
  for (const id of ['short','delayed']) el(id).onclick=()=>replay(cause,id);
  loadTrace(row.trace);
  const times = measure(row);
  el('scenario').textContent='Local HTTP recording with a 52 ms timeout and simulated clock offsets. '+
    (cause==='work'?'The first handler kept working. ':'The first handler finished before the timeout. ')+
    (probe==='short'?'Switch probes to keep the jobs fixed and change only the clock evidence.' :
      'One probe reply waited 110 ms. The midpoint estimate now gives the wrong answer.');
  const describe = ms=>ms===0?'Exact handoff':Math.abs(ms)+' ms '+(ms>0?'overlap':'gap');
  el('comparison').replaceChildren();
  for (const [title,value] of [
    ['Measured before clock shifts',describe(times.measuredMs)],
    ['Using half the round trip',describe(times.estimatedMs)],
    ['Do the logs prove overlap?',({always:'Yes',never:'No',ambiguous:'Uncertain'})[el('status').dataset.kind]]
  ]) {
    const cell=node('div');
    cell.append(node('small',title),node('b',value));
    el('comparison').append(cell);
  }
}

['Retry race','Hidden overlap','False alarm','Conflicting logs','HTTP replay'].forEach((title,i)=>{
  const b=node('button',title);
  b.onclick=()=>{
    if (i===samples.length) return replay('work','short');
    selectSample(i);
    loadTrace(samples[i]);
  };
  el('choices').append(b);
});
el('raw').oninput=()=>{
  reset();
  selectSample(-1);
  status('edited','Edited','Check the new trace.','The previous result no longer applies.');
};
el('run').onclick=()=>{
  check();
  if(matchMedia('(max-width: 800px)').matches) el('status').scrollIntoView({block:'start'});
};
el('choices').firstChild.click();
