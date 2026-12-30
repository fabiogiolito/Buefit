/* Ilustração isométrica da marmita, trazida do site antigo. Desenha de forma imperativa num <svg>;
   quem a usa em React é marmita.tsx. As texturas (TEX) têm o nome do ícone do ingrediente.
   (projeção espelhada: a frente da marmita fica à esquerda) */

const SLOT_NAMES = ['base', 'side', 'prot'];

const FRAME = `
  <defs>
    <rect id="mRim" x="-150" y="-105" width="300" height="210" rx="72" ry="72"/>
    <rect id="mInner" x="-142" y="-97" width="284" height="194" rx="66" ry="66"/>
    <linearGradient id="mWallGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#D8A96E"/><stop offset=".5" stop-color="#CE9C60"/><stop offset="1" stop-color="#BE8A4F"/>
    </linearGradient>
  </defs>
  <ellipse cx="0" cy="150" rx="235" ry="52" fill="#3B4229" opacity=".12"/>
  <g id="mWalls"></g><g id="mWallText"></g>
  <g id="mRimTop" transform="matrix(-0.866,0.5,0.866,0.5,0,0)"></g>
  <g id="mCavity"></g><g id="mFood"></g><g id="mHints"></g>`;

/**
 * Os compartimentos são 0, 1 e 2: da frente para trás.
 * @param {SVGSVGElement} svg
 * @param {(slot: number) => void} onSlot
 */
export function drawMarmita(svg, onSlot) {
  svg.innerHTML = FRAME; // limpa também o desenho anterior: em desenvolvimento o React corre os efeitos duas vezes
  const NS = 'http://www.w3.org/2000/svg';
  const iso  = (tx,ty)=>`matrix(-0.866,0.5,0.866,0.5,${tx},${ty})`;
  const proj = (x,y)=>({ X: -0.866*(x - y), Y: 0.5*(x + y) });
  const H = 78, SURF = 20, FLOOR = 38;
  let seed = 7;
  const rnd = ()=> (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sEl = (n, at, p)=>{
    const e = document.createElementNS(NS, n);
    for (const k in at) e.setAttribute(k, at[k]);
    if (p) p.appendChild(e);
    return e;
  };

  /* ---- contentor kraft ---- */
  const walls = svg.querySelector('#mWalls');
  for (let i = 0; i <= 60; i++){
    const t = i / 60, s = 0.82 + 0.18 * t;
    const g = sEl('g', {transform: iso(0, H - H * t)}, walls);
    sEl('use', {href:'#mRim', transform:`scale(${s})`, fill:'url(#mWallGrad)'}, g);
  }
  const shadeBase = sEl('g', {transform: iso(0, H)}, walls);
  sEl('use', {href:'#mRim', transform:'scale(0.82)', fill:'#A97C43', opacity:'.35'}, shadeBase);
  sEl('use', {href:'#mRim', fill:'#E7C08B'}, svg.querySelector('#mRimTop'));

  // wordmark impresso na parede frontal
  {
    const tg = sEl('g', {transform:'matrix(0.866,-0.5,0,1,72,102)'}, svg.querySelector('#mWallText'));
    sEl('image', {href:'/images/wordmark.png', x:-50, y:-32, width:100, height:52,
      preserveAspectRatio:'xMidYMid meet', opacity:'.85'}, tg);
  }

  // recorte da abertura (tudo o que está dentro fica atrás do rebordo)
  const clip = sEl('clipPath', {id:'mMouthClip'}, svg.querySelector('defs'));
  sEl('rect', {x:-142, y:-97, width:284, height:194, rx:66, ry:66, transform: iso(0,0)}, clip);

  // interior: parede interna escura + fundo kraft claro visível quando vazia
  const cavity = svg.querySelector('#mCavity');
  cavity.setAttribute('clip-path', 'url(#mMouthClip)');
  sEl('use', {href:'#mInner', transform: iso(0,0), fill:'#9C7038'}, cavity);
  const mFloor = sEl('g', {transform: iso(0, FLOOR)}, cavity);
  sEl('use', {href:'#mInner', transform:'scale(0.92)', fill:'#C79A5F'}, mFloor);

  /* ---- compartimentos (1/3 cada, trás → frente = prot → side → base) ---- */
  const BANDS = {
    prot: {x0:-148, x1:-42, cx:-92},
    side: {x0:-48,  x1:48,  cx:0},
    base: {x0:42,   x1:148, cx:92},
  };
  const foodRoot = svg.querySelector('#mFood');
  const slotG = {};
  ['prot','side','base'].forEach(s => {                       // ordem de profundidade
    slotG[s] = sEl('g', {'clip-path':'url(#mMouthClip)'}, foodRoot);
  });

  // hints com etiqueta, deitados no plano do compartimento
  const hintsRoot = svg.querySelector('#mHints');
  const hintG = {};
  for (const s of ['prot','side','base']){
    const b = BANDS[s];
    const hg = sEl('g', {class:'hint'}, hintsRoot);
    const hc = sEl('g', {'clip-path':'url(#mMouthClip)'}, hg);
    sEl('rect', {x:b.x0+6, y:-90, width:b.x1-b.x0-12, height:180, rx:18,
      class:'hint-shape', transform: iso(0, SURF)}, hc);
    const p = proj(b.cx, 0);
    const lg = sEl('g', {transform:`matrix(0.866,0.5,-0.866,0.5,${p.X},${p.Y + SURF})`}, hg);
    b.labelEl = sEl('text', {class:'hint-label', 'text-anchor':'middle', y:'7'}, lg);
    hintG[s] = hg;
  }

  /* ---- áreas clicáveis por compartimento (por cima da comida), também com o teclado ---- */
  const hitRoot = sEl('g', {'clip-path':'url(#mMouthClip)'}, svg);
  const HITS = { base: [45, 148], side: [-45, 45], prot: [-148, -45] };
  const hitEl = {};
  SLOT_NAMES.forEach((s, i) => {
    const [x0, x1] = HITS[s];
    const r = sEl('rect', {x:x0, y:-97, width:x1-x0, height:194, class:'hit', role:'button', tabindex:'0',
      transform: iso(0, SURF), fill:'transparent'}, hitRoot);
    r.addEventListener('click', () => onSlot(i));
    r.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      onSlot(i);
    });
    hitEl[s] = r;
  });

  /* ---- base de uma faixa: lateral com volume + topo ---- */
  function wobblyRect(x0, y0, x1, y1, j){
    const pts = [];
    const edge = (ax, ay, bx, by)=>{
      const steps = Math.max(2, Math.round(Math.hypot(bx-ax, by-ay) / 22));
      for (let i = 0; i < steps; i++){
        const t = i / steps;
        pts.push([ax + (bx-ax)*t + (rnd()*2-1)*j, ay + (by-ay)*t + (rnd()*2-1)*j]);
      }
    };
    edge(x0,y0, x1,y0); edge(x1,y0, x1,y1); edge(x1,y1, x0,y1); edge(x0,y1, x0,y0);
    let d = '';
    for (let i = 0; i < pts.length; i++){
      const [ax,ay] = pts[i], [bx,by] = pts[(i+1) % pts.length];
      const mx = (ax+bx)/2, my = (ay+by)/2;
      d += i === 0 ? `M ${mx} ${my} ` : `Q ${ax} ${ay} ${mx} ${my} `;
    }
    return d + 'Z';
  }
  function band(parent, b, colorSide, colorTop){
    const d = wobblyRect(b.x0, -103, b.x1, 103, 5);
    for (let y = SURF + FLOOR; y >= SURF + 2; y -= 2){
      sEl('path', {d, transform: iso(0, y), fill: colorSide}, parent);
    }
    sEl('path', {d, transform: iso(0, SURF), fill: colorTop}, parent);
  }

  /* ---- geradores de "ilustrações" de ingredientes ---- */
  const pt = (b, pad)=>({
    x: b.x0 + pad + rnd() * (b.x1 - b.x0 - 2*pad),
    y: -84 + rnd() * 168,
  });
  const grid = (b, rows, cols, padX)=>{
    const out = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        out.push({
          x: b.x0 + padX + (c + .5) * (b.x1 - b.x0 - 2*padX) / cols + (rnd()*2-1)*4,
          y: -80 + (r + .5 + (c % 2) * .3) * 160 / rows + (rnd()*2-1)*4,
        });
    return out.sort((a, bb) => (a.x + a.y) - (bb.x + bb.y)); // trás → frente
  };

  const DECOR = {
    grains(g, b, o){
      const {c, w = 7.5, h = 2.6, n = 55, op = .95} = o;
      for (let i = 0; i < n; i++){
        const q = pt(b, 12), p = proj(q.x, q.y);
        const y = p.Y + SURF - rnd() * 4;
        sEl('rect', {x:p.X, y, width:w, height:h, rx:h/2,
          transform:`rotate(${rnd()*180} ${p.X} ${y})`, fill:c, opacity:op}, g);
      }
    },
    dots(g, b, o){
      const {c, r = 2.2, n = 80, op = .9} = o;
      for (let i = 0; i < n; i++){
        const q = pt(b, 12), p = proj(q.x, q.y);
        sEl('circle', {cx:p.X, cy:p.Y + SURF - rnd()*3, r:r*(0.7 + rnd()*.6), fill:c, opacity:op}, g);
      }
    },
    lumps(g, b, o){
      const {c, n = 8} = o;
      for (let i = 0; i < n; i++){
        const q = pt(b, 18), p = proj(q.x, q.y);
        sEl('ellipse', {cx:p.X, cy:p.Y + SURF - 3, rx:13 + rnd()*8, ry:8 + rnd()*4, fill:c, opacity:.8}, g);
      }
    },
    heads(g, b, o){
      const {dark, mid, fleck, multi, rows = 5, cols = 2, r0 = 15, r1 = 21} = o;
      for (const q of grid(b, rows, cols, 20)){
        const r = r0 + rnd() * (r1 - r0);
        const p = proj(q.x, q.y);
        const y = p.Y + SURF - 5 - rnd() * 5;
        const hg = sEl('g', {transform:`translate(${p.X},${y})`}, g);
        const cm = multi ? multi[Math.floor(rnd() * multi.length)] : mid;
        sEl('ellipse', {cx:2, cy:3, rx:r, ry:r*.82, fill: multi ? cm : dark}, hg);
        sEl('ellipse', {cx:-r*.12, cy:-r*.14, rx:r*.88, ry:r*.72, fill:cm}, hg);
        if (fleck) for (let i = 0; i < 7; i++){
          const a = rnd()*Math.PI*2, rr = Math.sqrt(rnd())*r*.55;
          sEl('circle', {cx:Math.cos(a)*rr - r*.12, cy:Math.sin(a)*rr*.72 - r*.16,
            r:2 + rnd()*1.6, fill:fleck, opacity:.9}, hg);
        }
      }
    },
    cubes(g, b, o){
      const {top, l, r, s0 = 10, s1 = 15, rows = 6, cols = 3} = o;
      for (const q of grid(b, rows, cols, 16)){
        const s = s0 + rnd() * (s1 - s0);
        const p = proj(q.x, q.y);
        const x = p.X, y = p.Y + SURF - 6 - rnd() * 4;
        const w = s*.9, h = s*.5, d = s*.8;
        sEl('path', {d:`M ${x-w} ${y} L ${x} ${y+h} L ${x} ${y+h+d} L ${x-w} ${y+d} Z`, fill:l}, g);
        sEl('path', {d:`M ${x+w} ${y} L ${x} ${y+h} L ${x} ${y+h+d} L ${x+w} ${y+d} Z`, fill:r}, g);
        sEl('path', {d:`M ${x} ${y-h} L ${x+w} ${y} L ${x} ${y+h} L ${x-w} ${y} Z`, fill:top}, g);
      }
    },
    strips(g, b, o){
      const {c, w = 18, h = 4, n = 28, op = .85} = o;
      for (let i = 0; i < n; i++){
        const q = pt(b, 14), p = proj(q.x, q.y);
        const y = p.Y + SURF - rnd() * 4;
        sEl('rect', {x:p.X - w/2, y, width:w, height:h, rx:h/2,
          transform:`rotate(${30 + (rnd()*2-1)*12} ${p.X} ${y})`, fill:c, opacity:op}, g);
      }
    },
    balls(g, b, o){
      const {c, shade, r = 12, n = 9} = o;
      for (const q of grid(b, Math.ceil(n/2), 2, 20).slice(0, n)){
        const p = proj(q.x, q.y);
        const y = p.Y + SURF - 4 - rnd() * 4;
        sEl('circle', {cx:p.X + 1.5, cy:y + 2, r, fill:shade}, g);
        sEl('circle', {cx:p.X - r*.12, cy:y - r*.12, r:r*.88, fill:c}, g);
      }
    },
    egg(g, b, o){
      const {n = 8} = o;
      for (const q of grid(b, 4, 2, 20).slice(0, n)){
        const p = proj(q.x, q.y);
        const y = p.Y + SURF - 4;
        sEl('ellipse', {cx:p.X, cy:y, rx:14, ry:9.5, fill:'#FBF4DC'}, g);
        sEl('circle', {cx:p.X, cy:y, r:5.5, fill:'#EEC84A'}, g);
      }
    },
    swirl(g, b, o){
      const {c, n = 7, op = .3} = o;
      for (let i = 0; i < n; i++){
        const q = pt(b, 20), p = proj(q.x, q.y);
        const y = p.Y + SURF - 2;
        sEl('rect', {x:p.X - 22, y, width:44, height:5, rx:2.5,
          transform:`rotate(${30 + (rnd()*2-1)*8} ${p.X} ${y})`, fill:c, opacity:op}, g);
      }
    },
  };

  /* ---- ilustração por textura de ingrediente ---- */
  const TEX = {
    'f-rice':    {top:'#F2E9D0', side:'#CBBB8E', decor:[['lumps',{c:'#FAF3E1'}],['grains',{c:'#D9CCA4'}]]},
    'f-riceY':   {top:'#EFD483', side:'#C9A952', decor:[['lumps',{c:'#F6E3A0'}],['grains',{c:'#D9B84E'}]]},
    'f-riceMix': {top:'#F4E9C8', side:'#CDBC90', decor:[['grains',{c:'#D9CCA4'}],['dots',{c:'#C96F4A',r:3,n:14}],['dots',{c:'#8FA663',r:3,n:14}]]},
    'f-riceHerb':{top:'#F3EED6', side:'#CBBF98', decor:[['grains',{c:'#D9CCA4'}],['dots',{c:'#7A9147',r:2.6,n:20}]]},
    'f-riceBr':  {top:'#DCC9A2', side:'#B29A6E', decor:[['lumps',{c:'#E5D4AE'}],['grains',{c:'#B7A071'}]]},
    'f-pure':    {top:'#F5E7C4', side:'#CDB988', decor:[['lumps',{c:'#FBF0D6'}],['swirl',{c:'#C9A96B'}]]},
    'f-pureO':   {top:'#F0C787', side:'#C79A55', decor:[['lumps',{c:'#F6D9A6'}],['swirl',{c:'#C98F3F'}]]},
    'f-cuscuz':  {top:'#EFDFB2', side:'#C6B27E', decor:[['dots',{c:'#B08A46',r:1.6,n:130}]]},
    'f-pasta':   {top:'#F2DA8F', side:'#C9AC58', decor:[['strips',{c:'#D9B854',w:30,h:4.5,n:26}]]},
    'f-pastaBr': {top:'#D9BE87', side:'#AE9159', decor:[['strips',{c:'#B29057',w:30,h:4.5,n:26}]]},
    'f-grain':   {top:'#E7D5A4', side:'#BCA671', decor:[['dots',{c:'#A88B4D',r:1.8,n:100}]]},
    'f-lentil':  {top:'#C7A97B', side:'#9C7E50', decor:[['dots',{c:'#7E5E33',r:2.6,n:90}]]},
    'f-chick':   {top:'#EAD299', side:'#C0A25C', decor:[['balls',{c:'#E3C782',shade:'#C6A257',r:5.5,n:34}]]},
    'f-root':    {top:'#E8B678', side:'#BC8543', decor:[['cubes',{top:'#EFC084',l:'#D89A50',r:'#C08034'}]]},
    'f-mush':    {top:'#DED2BC', side:'#B3A488', decor:[['heads',{dark:'#B7A88C',mid:'#D3C6AB'}]]},
    'f-green':   {top:'#6E7A47', side:'#55613A', decor:[['heads',{dark:'#5C6A3D',mid:'#7E8A55',fleck:'#95A263'}]]},
    'f-cabbage': {top:'#9C7191', side:'#77506D', decor:[['strips',{c:'#B48CA9',w:24}],['strips',{c:'#6E4664',w:20,n:16}]]},
    'f-veg':     {top:'#C9BC7E', side:'#9E9155', decor:[['heads',{multi:['#C96F4A','#8FA663','#E8B76E'],r0:11,r1:16,rows:6}]]},
    'f-cauli':   {top:'#F0EAD5', side:'#C9C0A4', decor:[['heads',{dark:'#DAD0B2',mid:'#EFE8D2',fleck:'#E0D7BC'}]]},
    'f-carrot':  {top:'#E89E52', side:'#BC7529', decor:[['balls',{c:'#F2B269',shade:'#D08334',r:8,n:16}]]},
    'f-beet':    {top:'#A85C6E', side:'#7E3E50', decor:[['cubes',{top:'#B96C7E',l:'#94485C',r:'#7E3A4C'}]]},
    'f-beans':   {top:'#BD8D5F', side:'#94663B', decor:[['grains',{c:'#8A5E31',w:9,h:4.5,n:70}]]},
    'f-gbean':   {top:'#A3B368', side:'#7C8C46', decor:[['grains',{c:'#7E9448',w:17,h:3.5,n:45}]]},
    'f-meat':    {top:'#A9755B', side:'#7E5240', decor:[['strips',{c:'#8A5940'}]]},
    'f-meatD':   {top:'#8C5B47', side:'#66402F', decor:[['strips',{c:'#6E4432'}]]},
    'f-balls':   {top:'#B27A5C', side:'#8A573E', decor:[['balls',{c:'#A5674C',shade:'#8A5138',r:12,n:9}]]},
    'f-chicken': {top:'#DCA96C', side:'#B27F42', decor:[['strips',{c:'#C08D4B'}]]},
    'f-turkey':  {top:'#E3BC8B', side:'#BC9257', decor:[['strips',{c:'#C9A063'}]]},
    'f-egg':     {top:'#F4E7B7', side:'#CBBB84', decor:[['egg',{}]]},
    'f-fish':    {top:'#EBE0C8', side:'#C2B494', decor:[['strips',{c:'#CFC0A0'}]]},
    'f-salmon':  {top:'#EFA184', side:'#C67350', decor:[['strips',{c:'#D9825F'}],['strips',{c:'#F6C0A9',w:14,h:2.5,n:18}]]},
    'f-tuna':    {top:'#C77E6E', side:'#9C5546', decor:[['strips',{c:'#A8604F'}]]},
    'f-shrimp':  {top:'#F2A483', side:'#C67750', decor:[['balls',{c:'#EE9573',shade:'#D0704C',r:9,n:12}]]},
    'f-pork':    {top:'#C4906E', side:'#996843', decor:[['strips',{c:'#A6714C'}]]},
    'f-tofu':    {top:'#F5EFDC', side:'#CCC4A8', decor:[['cubes',{top:'#FBF6E6',l:'#E8E0C6',r:'#D8CEB0'}]]},
    'f-tempeh':  {top:'#D8BD90', side:'#AE9263', decor:[['dots',{c:'#8A6A38',r:2.4,n:80}]]},
  };

  /* ---- API ---- */
  return {
    /** @param {number} slot @param {string | null} tex */
    fill(slot, tex) {
      const s = SLOT_NAMES[slot];
      slotG[s].innerHTML = '';
      const conf = TEX[tex] || TEX['f-rice'];
      const g = sEl('g', {class:'food-rise'}, slotG[s]);
      band(g, BANDS[s], conf.side, conf.top);
      (conf.decor || []).forEach(([type, opts]) => DECOR[type](g, BANDS[s], opts || {}));
      hintG[s].classList.add('hidden');
    },
    /** @param {number} slot */
    clear(slot) {
      slotG[SLOT_NAMES[slot]].innerHTML = '';
      hintG[SLOT_NAMES[slot]].classList.remove('hidden');
    },
    /** Etiqueta desenhada e nome acessível do compartimento.
     *  @param {number} slot @param {string} text @param {string} name */
    label(slot, text, name) {
      BANDS[SLOT_NAMES[slot]].labelEl.textContent = text;
      hitEl[SLOT_NAMES[slot]].setAttribute('aria-label', name);
    },
    /** @param {number} slot */
    step(slot) {
      SLOT_NAMES.forEach((s, i) => hintG[s].classList.toggle('on', i === slot));
    },
  };
}
