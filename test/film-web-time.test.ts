import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { newFilm } from '../src/film/format.ts';
import { Camera } from '../src/film/host/camera.ts';
import { Pages } from '../src/film/host/pages.ts';
import { LocalServer } from '../src/film/host/server.ts';
import { readFilm } from '../src/film/project.ts';

// One moment of a page is always the same picture, whichever way the film gets there.

const [W, H] = [160, 90];
const folder = mkdtempSync(join(tmpdir(), 'jatraa-web-'));
let server: LocalServer;
let pages: Pages;
let cameras: Camera[];
before(async () => { server = await LocalServer.start(); pages = new Pages(server, folder); const first = await Camera.open(server); cameras = [first, await first.another(), await first.another()]; });
after(async () => { for (const camera of [...cameras].reverse()) await camera.close(); await pages.close(); server.close(); rmSync(folder, { recursive: true, force: true }); });

const page = (html: string) => ({ id: 'page', type: 'web', html });
const LIGHT = Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
/** The browser leaves out movements of less than 1/25000 of a thing's size, which can round the light of an edge the other way, by one part in 255. */
const same = (a: Buffer, b: Buffer) => a.equals(b) || a.every((v, i) => Math.abs(LIGHT[v]! - LIGHT[b[i]!]!) < 2.5 / 255);

const RUNNING: Record<string, object> = {
  'a script that remembers': page('<body style="margin:0"><canvas id="c" width="160" height="90"></canvas><script>let x=0;const g=c.getContext("2d");function f(){x+=2+Math.random();g.fillStyle=`hsl(${x*3%360} 80% 50%)`;g.fillRect(x%160,40+30*Math.sin(x/20),8,8);requestAnimationFrame(f)}f()</script>'),
  'timers that add things': page('<body style="margin:0;color:#fff;font:14px Inter"><b id="n"></b><script>let i=0;setInterval(()=>{n.textContent=++i+" "+(Date.now()%100000);const b=document.createElement("i");b.style.cssText="display:inline-block;width:8px;height:8px;background:#fc0;animation:a .4s both";document.body.append(b)},130)</script><style>@keyframes a{from{transform:translateY(40px);opacity:0}}</style>'),
  'transitions and their events': page('<body style="margin:0"><div id="b" style="width:30px;height:30px;background:#0af;transition:transform .8s cubic-bezier(.2,0,0,1),background .5s"></div><script>setTimeout(()=>{b.style.transform="translate(100px,50px) scale(1.5)";b.style.background="#f0a"},300);b.addEventListener("transitionend",(e)=>{if(e.propertyName==="transform")b.style.transform="none"})</script>'),
  'WebGL': page('<body style="margin:0"><canvas id="c" width="160" height="90"></canvas><script>const g=c.getContext("webgl2");const p=g.createProgram();for(const [t,s] of [[g.VERTEX_SHADER,"void main(){float a=t+float(gl_VertexID)*2.094;gl_Position=vec4(cos(a)*.6,sin(a)*.8,0,1);}"],[g.FRAGMENT_SHADER,"out vec4 o;void main(){o=vec4(.5+.5*sin(t),gl_FragCoord.x/160.,.4,1);}"]]){const h=g.createShader(t);g.shaderSource(h,"#version 300 es\\nprecision highp float;uniform float t;"+s);g.compileShader(h);g.attachShader(p,h)}g.linkProgram(p);g.useProgram(p);(function f(ms){g.clear(g.COLOR_BUFFER_BIT);g.uniform1f(g.getUniformLocation(p,"t"),(ms||0)/500);g.drawArrays(g.TRIANGLES,0,3);requestAnimationFrame(f)})(0)</script>'),
  'a component': { id: 'page', type: 'web', code: 'import { useState, useEffect } from "react"; import { useCurrentFrame, spring } from "remotion"; export default function Box() { const frame = useCurrentFrame(); const [n, set] = useState(0); useEffect(() => { const id = setInterval(() => set((v) => v + 1), 200); return () => clearInterval(id); }, []); return <div style={{ position: "absolute", left: 10 + frame, top: 10, width: 20 + n * 4, height: 40, background: "#fff", transform: `scale(${spring({ frame, fps: 30 })})` }} />; }' },
};
const component = (code: string) => ({ id: 'page', type: 'web', code: `import { useEffect, useState } from 'react'; import { useCurrentFrame } from 'remotion'; export default function Box() { const frame = useCurrentFrame(); ${code} }` });
Object.assign(RUNNING, {
  'a component that starts a transition': component('return <div style={{ width: 40, height: 40, background: "#fff", transition: "transform 1s linear", transform: frame >= 10 ? "translateX(100px)" : "none" }} />;'),
  'a component that starts a timer': component('const [x, set] = useState(0); useEffect(() => { if (frame > 12) { const id = setTimeout(() => set(80), 400); return () => clearTimeout(id); } }, [frame > 12]); return <div style={{ marginLeft: x + frame / 4, width: 40, height: 40, background: "#fff" }} />;'),
});
const FRAMES = [0, 1, 7, 15, 16, 30, 45, 59];
const waiting = Object.entries(RUNNING);
test('forwards, backwards and jumping about', async () => {
  await Promise.all(cameras.map(async (camera) => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [name, layer] = next;
      const first = new Map<number, Buffer>();
      for (const [n, order] of [FRAMES, [...FRAMES].reverse(), [45, 1, 59, 7, 30, 0, 16, 15]].entries()) {
        // Another page each time, so that nothing is remembered.
        await camera.load(readFilm({ ...newFilm('test', { width: W, height: H, background: '#000000', length: 4000 }), layers: [{ ...layer, css: `/* ${n} */` }] }));
        for (const f of order) { const { body } = await camera.ask('frame', { T: (f * 1000) / 30, scale: 1, pixels: 'rgba', bare: false }); const before = first.get(f); if (before) assert.ok(same(body, before), `${name}: frame ${f} is another one the ${n + 1}. time`); else first.set(f, body); }
      }
      assert.ok(new Set([...first.values()].map((b) => b.toString('base64'))).size > 3, `${name} moves`);
    }
  }));
});
