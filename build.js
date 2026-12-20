'use strict';
const fs = require('node:fs');
const load = path => fs.readFileSync(path, 'utf8');
const names = ['retry','always','never','conflict'];
const samples = names.map(name=>JSON.parse(load('examples/'+name+'.json')));
const bundle = {
  CSS:load('style.css'), ENGINE:load('engine.js'), VIEW:load('view.js'),
  SAMPLES:'const samples = '+JSON.stringify(samples)+';'
};
const page = load('layout.html').replace(/\/\* ([A-Z]+) \*\//g, (_,name)=>bundle[name]);
fs.mkdirSync('release',{recursive:true});
fs.writeFileSync('release/index.html',page);
