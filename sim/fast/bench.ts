import { Sim, newGame } from '../engine';
import { FastGame } from './game';
function run(make: () => any, label: string) {
  const t0 = performance.now(); let d = 0, clones = 0;
  for (let g = 0; g < 3000; g++) {
    const x = make();
    while (!x.over) { const o = x.options(); x.clone(); clones++; x.apply(o[(Math.random() * o.length) | 0]); d++; }
  }
  const s = (performance.now() - t0) / 1000;
  console.log(label.padEnd(5), Math.round(d / s), 'decisions+clones/sec');
}
run(() => new Sim(newGame('ffa3')), 'real');
run(() => new FastGame('ffa3'), 'fast');
