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
    always:['Certain','Both jobs ran at once.','Every feasible clock adjustment leaves some overlap.'],
    never:['Certain','The jobs stayed separate.','No feasible clock adjustment puts both jobs in the same millisecond.'],
    ambiguous:['Ambiguous','Both outcomes fit the logs.','Try two different corrections below. Each one respects every recorded bound.']
  };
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

function check(){
  reset();
  const raw=el('raw').value;
  try{
    const r=Witness.analyze(raw);
    sensitivity(r);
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
  [...el('choices').children].forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
}
['Retry race','Hidden overlap','False alarm','Conflicting logs'].forEach((title,i)=>{
  const b=node('button',title);
  b.onclick=()=>{
    selectSample(i);
    const {clocks,jobs,links}=samples[i];
    const lines=items=>items.map(x=>'    '+JSON.stringify(x)).join(',\n');
    el('raw').value='{\n  "clocks": '+JSON.stringify(clocks)+',\n  "jobs": [\n'+
      lines(jobs)+'\n  ],\n  "links": [\n'+lines(links)+'\n  ]\n}';
    check();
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
