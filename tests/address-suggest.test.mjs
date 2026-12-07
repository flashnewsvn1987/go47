import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
// Kiểm thử script gợi ý địa chỉ bằng DOM giả (không cần trình duyệt)

class El {
  constructor(tag){ this.tag=tag; this.children=[]; this.attrs={}; this.listeners={}; this.dataset={}; this.value=''; this.placeholder=''; this.hidden=false; this.textContent=''; this.className=''; this.parentElement=null;
    const set=new Set(); this.classList={ add:(c)=>set.add(c), toggle:(c,f)=>f?set.add(c):set.delete(c), has:(c)=>set.has(c) }; }
  setAttribute(k,v){ this.attrs[k]=v; } removeAttribute(k){ delete this.attrs[k]; }
  append(...n){ for(const c of n){ c.parentElement=this; this.children.push(c);} }
  set innerHTML(_){ this.children=[]; } 
  addEventListener(t,f){ (this.listeners[t] ??= []).push(f); }
  dispatchEvent(e){ (this.listeners[e.type]||[]).forEach(f=>f(e)); }
  select(){} scrollIntoView(){} removeAttribute2(){}
  fire(t,e={}){ (this.listeners[t]||[]).forEach(f=>f({type:t,preventDefault(){},...e})); }
}
const host = new El('div'); const inp = new El('input'); host.append(inp); inp.dataset.suggest='address';
globalThis.document = { createElement:(t)=>new El(t), querySelectorAll:()=>[inp] };
Object.defineProperty(globalThis,'navigator',{value:{},configurable:true}); globalThis.Event = class { constructor(type){ this.type=type; } };
globalThis.window = { setTimeout: (f,ms)=>setTimeout(f,ms) };
const calls=[];
globalThis.fetch = async (u) => { calls.push(String(u)); if (String(u).startsWith('/api/map/place')) return { json: async()=>({ ok:true, place:{lat:1.5,lng:2.5} }) }; return { json: async()=>({ ok:true, places:[{label:'Đường Nguyễn Tất Thành',sub:'Tân Lập, Buôn Ma Thuột',lat:12.68,lng:108.04},{label:'Chợ Tân Tiến',sub:'Ea Kar',lat:0,lng:0,ref:'goong:abc'}] }) }; };
const out = buildSync({ entryPoints: ['src/scripts/address-suggest.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
test('gợi ý địa chỉ: gõ → danh sách → chọn bằng phím/chạm, cache, xóa tọa độ khi sửa chữ', async () => {
  const list = host.children[1];
  assert.equal(inp.attrs.role,'combobox'); assert.equal(list.hidden,true);
  inp.value='nguyen tat'; inp.fire('input');
  await new Promise(r=>setTimeout(r,550));
  assert.equal(calls.length,1); assert.match(calls[0],/^\/api\/map\/search\?q=nguyen%20tat&lat=12\.6667&lng=108\.0500$/);
  assert.equal(list.hidden,false); assert.equal(list.children.length,2); assert.equal(inp.attrs['aria-expanded'],'true');
  // bàn phím
  inp.fire('keydown',{key:'ArrowDown'}); inp.fire('keydown',{key:'Enter'});
  await new Promise(r=>setTimeout(r,20));
  assert.equal(inp.value,'Đường Nguyễn Tất Thành, Tân Lập, Buôn Ma Thuột'); assert.equal(inp.dataset.lat,'12.68'); assert.equal(list.hidden,true);
  // gõ tiếp xóa tọa độ
  inp.value+=' x'; inp.fire('input'); 
  // gõ lại cùng từ khóa → dùng cache, không gọi lại
  inp.value='nguyen tat'; inp.fire('input'); await new Promise(r=>setTimeout(r,550)); assert.equal(calls.length,1); assert.equal(list.children.length,2);
  // chọn bằng pointerdown
  list.children[1].fire('pointerdown'); await new Promise(r=>setTimeout(r,20));
  assert.equal(inp.value,'Chợ Tân Tiến, Ea Kar'); 
  await new Promise(r=>setTimeout(r,20));
  assert.equal(calls.at(-1),'/api/map/place?ref=goong%3Aabc'); assert.equal(inp.dataset.lat,'1.5'); assert.equal(inp.dataset.lng,'2.5'); assert.equal(inp.dataset.label,inp.value);
});
