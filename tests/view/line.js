// Used by look.py: stop the fight, stand one of each body in the Drain, and let us move them by hand.
() => { globalThis.fakeStop = true; const c = grinder.cast; c.hello({creatures:[], items:[]}); c.snap = c.events = () => {}; const B=["hound","brute","stalker","crawler","wretch"];
 grinder.ids = B.map((b,i)=>{ const id = 1000+i*7+(globalThis.off||0); c.enter({id, name:b, body:b, x: 27.5+i*0, y: 7+i*3, z:0, a:0, hp:100, parts:{head:50,body:100,armL:40,armR:40,legs:{hound:4,crawler:6}[b]||2}, held:null, kills:0}); return id; });
 const P=[[8,8],[8,12],[8,16],[8,20],[8,23]];
 grinder.put = (i,x,y,a,st=0,hp=100)=>{ const cc=c.all.get(grinder.ids[i]); const f=grinder.place.floorAt(x,y); c.tracks.set(grinder.ids[i],[[0,x,y,f,a,st,hp]]); };
 document.body.classList.add("bare");
 // One creature alone in front of the camera: which, how far, how high to look, the way it faces, where we stand, its state
 grinder.pose1 = (i, far, h, turn, from, st = 0, fov = 45) => { for (let k = 0; k < 5; k++) if (k !== i) grinder.put(k, 30 + k * 4, 66, 0); grinder.put(i, 48, 40, Math.PI * .5 + turn, st); grinder.fix([48 + far * Math.cos(from), h + .35, 40 + far * Math.sin(from)], [48, h, 40], fov); };
 // Run back and forth past the camera at this speed
 grinder.run = (i, v) => { const id = grinder.ids[i], t0 = performance.now(); clearInterval(grinder.timer); const l = []; c.tracks.set(id, l); grinder.timer = setInterval(() => { const t = (performance.now() - t0) / 1000, a = t * v / 5; const x = 48 + Math.cos(a) * 5, y = 40 + Math.sin(a) * 5; l.push([performance.now() / 50, x, y, grinder.place.floorAt(x, y), a + Math.PI / 2, 1, 100]); if (l.length > 9) l.shift(); }, 50); };
 // Things that happen, told as the server tells them
 grinder.tell = (i, e) => { const id = grinder.ids[i], o = grinder.one(i); c.happen({ id, x: o?.pos.x, y: o?.pos.z, z: (o?.pos.y ?? 0) + 1, ...e }); };
 // Fix the camera to a creature: this far, beside it (side 1.57), in front (0)
 grinder.with = (i, far, h, from) => { grinder.pose = (cam) => { const o = grinder.one(i), a = o.a + from; cam.position.set(o.pos.x + far * Math.cos(a), o.pos.y + h + .3, o.pos.z + far * Math.sin(a)), cam.lookAt(o.pos.x, o.pos.y + h, o.pos.z), (cam.fov = 48), (cam.near = .07), (cam.far = 200), (grinder.watch.above = false), cam.updateProjectionMatrix(), cam.updateMatrixWorld(); }; };
 grinder.one = (i) => c.all.get(grinder.ids[i]);
 return true; }
