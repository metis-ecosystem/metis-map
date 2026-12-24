/* METIS ecosystem map: live site. Reads from Supabase (public data), writes only through the rules in schema.sql. */
"use strict";
const R = 500, R1 = 0.36*R, R2 = 0.70*R, PI = Math.PI;
const RG0 = R+14, RGM = R+70, RG1 = R+126;   // outer ring: Africa-wide band, then Global band
const COUNTRIES = {
  ET:{name:'Ethiopia', a0:PI},
  KE:{name:'Kenya',    a0:1.5*PI},
  NG:{name:'Nigeria',  a0:0},
  UG:{name:'Uganda',   a0:0.5*PI}
};
const SCOPES = {AF:'Africa-wide', GL:'Global'};
const isGlobal = c => c==='AF' || c==='GL';
const cname = c => c==='RG' ? 'Africa-wide and global' : (COUNTRIES[c] ? COUNTRIES[c].name : SCOPES[c]);
const ROLES = ['funding','implementation','research','data sharing','regulation','technical support','knowledge exchange'];
const TO_PROFILE = ['serves','represents'], FROM_PROFILE = ['served by','represented by'];
const FLIP = {'serves':'served by','served by':'serves','represents':'represented by','represented by':'represents'};
const DIMS = {
  gender:    {label:'Gender',     v:'--gender',   t:'--gender-t',   hex:'#8aa100', about:'Women farmers, households, self-help groups, cooperatives and communities. This dimension holds contextual profiles rather than a list of actors, and shows differences across regions and farming systems. Each profile can be linked to the services and organisations that serve or represent these women, such as women farmers\' associations.'},
  advisory:  {label:'Advisory',   v:'--advisory', t:'--advisory-t', hex:'#2f9e44', about:'Public extension, NGOs, private providers, researchers, farmer organisations, cooperatives and community-based advisors.'},
  ai:        {label:'AI',         v:'--ai',       t:'--ai-t',       hex:'#0b8a9e', about:'AI researchers, universities, developers, enterprises, grassroots communities, innovation hubs and investors.'},
  governance:{label:'Governance', v:'--gov',      t:'--gov-t',      hex:'#0b5d36', about:'Government, regulators, standards bodies, policy institutions, civil society and development partners, with the strategies and investments they steward.'}
};
Object.defineProperty(DIMS,'advisory_ai',{value:{label:'Advisory and AI',v:DIMS.ai.v,t:DIMS.ai.t,hex:DIMS.ai.hex,about:'Services that are both advisory and AI-based, shown on the boundary between the two.'},enumerable:false});
const inDim = (n,d) => n.theme===d || (!!n.bridge && (d==='advisory'||d==='ai'));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));


const $ = id => document.getElementById(id);
const safeUrl = u => { try { const x = new URL(u); return (x.protocol==='https:'||x.protocol==='http:') ? x.href : ''; } catch(e) { return ''; } };
let zc = null, zd = null, selected = null, graph = {nodes:[], links:[], byId:new Map()};
let session = null, myRole = null;      // myRole: contributor | reviewer | admin | null
let myUid = null;

const CFG = window.METIS || {};
if (!window.supabase || !CFG.SUPABASE_URL) { document.getElementById('panel').innerHTML = '<p class="bigerr">The site is not configured. Check config.js.</p>'; throw new Error('no config'); }
const sb = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:false}});
const PUBLIC_COLS = 'id,code,scope,kind,dimension,name,type,who,what,where_text,when_text,why,image_path,refs,status,created_at';
const AUTH_COLS = PUBLIC_COLS + ',created_by';

const IMG_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/;
const imgUrl = p => (p && IMG_RE.test(p)) ? sb.storage.from('node-images').getPublicUrl(p).data.publicUrl : '';

async function fetchAll(make){
  const out = []; let from = 0;
  for (;;){
    const {data, error} = await make().range(from, from+999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
    from += 1000;
  }
  return out;
}
let rawRecords = [], rawLinks = [];
async function loadData(){
  rawRecords = await fetchAll(() => sb.from('records').select(session ? AUTH_COLS : PUBLIC_COLS).order('created_at').order('id'));
  rawLinks = await fetchAll(() => sb.from('links').select('id,from_id,to_id,relationship,status').order('id'));
}
const hash = s => { let h = 2166136261; for (let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h,16777619); } return (h>>>0)/4294967296; };

function build(){
  const recs = rawRecords.filter(r => r.status!=='rejected' || r.created_by===myUid);
  const nodes = recs.filter(r => r.status!=='rejected').map(r => {
    const n = {id:r.id, code:r.code, cc:r.scope, kind:r.kind, theme:(r.dimension==='advisory_ai' ? (r.kind==='activity' ? null : 'advisory') : r.dimension), bridge:r.dimension==='advisory_ai', name:r.name, type:r.type||'', who:r.who||'', what:r.what||'', where:r.where_text||'', when:r.when_text||'', why:r.why||'', refs:Array.isArray(r.refs)?r.refs:[], status:r.status, createdBy:r.created_by||null, img:imgUrl(r.image_path)};
    n.r = n.img ? (n.kind==='activity'?17 : n.kind==='profile'?20 : 19) : (n.kind==='activity'?9 : n.kind==='profile'?13 : 11);
    return n;
  });
  const byId = new Map(nodes.map(n => [n.id,n]));
  const good = [];
  rawLinks.forEach(l => {
    const ra = byId.get(l.from_id), rb = byId.get(l.to_id); if (!ra || !rb) return;
    const glob = isGlobal(ra.cc) || isGlobal(rb.cc);
    const cross = !glob && ra.cc!==rb.cc;
    good.push({id:l.id, source:l.from_id, target:l.to_id, role:l.relationship, kind: cross?'cross':glob?'glob':'local', status:l.status, key:l.id});
  });
  const gl = nodes.filter(n => isGlobal(n.cc));
  gl.forEach((n,i) => {
    const ccs = new Set(); good.forEach(l => { const o = l.source===n.id ? l.target : l.target===n.id ? l.source : null; if (o && !isGlobal(byId.get(o).cc)) ccs.add(byId.get(o).cc); });
    let sx = 0, sy = 0; ccs.forEach(c => { const w = wedge(c), a = (w.a0+w.a1)/2; sx += Math.cos(a); sy += Math.sin(a); });
    n.ang = (ccs.size && Math.hypot(sx,sy) > 0.6*ccs.size) ? Math.atan2(sy,sx) : -PI/2 + (hash(n.id)*2*PI);
  });
  const bridgeReg = c => { const g = regionsOf(c), am = g.advisory.a1; return {r0:R1, r1:R2, a0:am-0.2, a1:am+0.2}; };
  const regionOf = n => isGlobal(n.cc) ? BAND[n.cc] : n.bridge ? bridgeReg(n.cc) : (n.kind==='activity' ? wedge(n.cc) : regionsOf(n.cc)[n.theme]);
  const tgt = n => {
    if (isGlobal(n.cc)) return pol((BAND[n.cc].r0+BAND[n.cc].r1)/2, n.ang);
    if (n.kind==='activity'){ const w = wedge(n.cc); return pol(0.52*R, (w.a0+w.a1)/2); }
    return centre(regionOf(n));
  };
  const sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(good).id(n => n.id).distance(70).strength(l => l.kind==='local'?0.2:0))
    .force('charge', d3.forceManyBody().strength(-90).distanceMax(150))
    .force('x', d3.forceX(n => tgt(n)[0]).strength(n => n.kind==='activity'?0.04:0.12))
    .force('y', d3.forceY(n => tgt(n)[1]).strength(n => n.kind==='activity'?0.04:0.12))
    .force('collide', d3.forceCollide(n => n.r+(isGlobal(n.cc)?14:20)))
    .stop();
  const clampNode = n => clampTo(n, regionOf(n), isGlobal(n.cc) ? n.r+8 : n.kind==='activity' ? 18 : n.r+14);
  nodes.forEach(n => { const t = tgt(n); n.x = t[0]+(hash(n.id+'x')-.5)*30; n.y = t[1]+(hash(n.id+'y')-.5)*30; });
  for (let i=0;i<320;i++){ sim.tick(); nodes.forEach(clampNode); }
  graph = {nodes, links:good, byId};
  if (selected && !byId.has(selected)) selected = null;
}
/* ---------- guidance for each question, from the Who/What/Where/When/Why framework ---------- */
const HINTS = {
  gender:{
    who:'Age, languages, literacy, socioeconomic circumstances, household composition, farming roles, land tenure, access to technology and participation in women\u2019s organisations.',
    what:'Crop and livestock production, water collection, household responsibilities, marketing, food preparation, financial management and care work.',
    where:'Agroecological regions, farming systems, farms, households, markets and community spaces.',
    when:'Agricultural seasons, planting and harvesting periods, daily workloads, market cycles and seasonal vulnerabilities.',
    why:'Household food security, nutrition, income generation, livelihood security, autonomy and wider aspirations.',
    extra:'Describe one group of women farmers, for example a region or farming system. Differences between groups are the point, so add several profiles instead of one average.'},
  advisory:{
    who:'Public extension services, NGOs, private advisory providers, agricultural researchers, farmer organisations, cooperatives and community-based advisors.',
    what:'Advisory programmes, agricultural projects, training activities, demonstration plots, knowledge resources and digital advisory services.',
    where:'Geographical coverage, farming systems, agricultural sectors and populations served.',
    when:'Programme duration, seasonal activities and periods of heightened advisory demand.',
    why:'Food security, productivity, subsistence, commercialisation, livelihood improvement, resilience and other institutional objectives.'},
  ai:{
    who:'AI researchers, universities, developers, enterprises, grassroots AI communities, innovation hubs and investors.',
    what:'AI projects, datasets, language models, benchmarking resources, applications, infrastructure and research programmes.',
    where:'Locations of technical expertise, infrastructure and project implementation.',
    when:'Project timelines, funding periods, development stages and planned investments.',
    why:'Research objectives, commercial interests, development objectives and locally identified challenges.'},
  governance:{
    who:'Government ministries, regulatory authorities, standards bodies, policy institutions, civil society organisations and development partners.',
    what:'National AI strategies, agricultural policies, digital agriculture roadmaps, data governance frameworks, public investments and partnership agreements.',
    where:'National, subnational and regional jurisdictions.',
    when:'Policy development, implementation periods, review cycles and investment timelines.',
    why:'Public policy objectives, institutional mandates, inclusion, sovereignty, economic development and risk management.'},
  activity:{
    who:'The organisations involved are added as connections below, with the role each one plays (funding, implementation, research, data sharing, regulation, technical support or knowledge exchange).',
    what:'The project, programme, policy, agreement or investment, and the assets it produces.',
    where:'Geographical coverage or jurisdiction.',
    when:'Start and end dates, funding periods, review cycles.',
    why:'The objective the initiative is meant to achieve.'}
};
/* ---------- geometry ---------- */
function wedge(c){ const a0 = COUNTRIES[c].a0; return {r0:0, r1:R, a0, a1:a0+PI/2}; }
function regionsOf(c){
  const a0 = COUNTRIES[c].a0, a1 = a0+PI/2, am = a0+PI/4;
  return {
    gender:    {r0:0,  r1:R1, a0,     a1},
    advisory:  {r0:R1, r1:R2, a0,     a1:am},
    ai:        {r0:R1, r1:R2, a0:am,  a1},
    governance:{r0:R2, r1:R,  a0,     a1}
  };
}
const BAND = {AF:{r0:RG0, r1:RGM, a0:0, a1:2*PI, full:true}, GL:{r0:RGM, r1:RG1, a0:0, a1:2*PI, full:true}};
const pol = (r,a) => [r*Math.cos(a), r*Math.sin(a)];
function sector(g){
  if (g.full){
    const f = r => `M${r},0 A${r},${r} 0 1 1 ${-r},0 A${r},${r} 0 1 1 ${r},0 Z`;
    return f(g.r1)+' '+f(g.r0);
  }
  const [x0,y0]=pol(g.r1,g.a0), [x1,y1]=pol(g.r1,g.a1), [x2,y2]=pol(g.r0,g.a1), [x3,y3]=pol(g.r0,g.a0);
  const big = (g.a1-g.a0)>PI ? 1 : 0;
  return `M${x0},${y0} A${g.r1},${g.r1} 0 ${big} 1 ${x1},${y1} L${x2},${y2}` + (g.r0>0 ? ` A${g.r0},${g.r0} 0 ${big} 0 ${x3},${y3} Z` : ' Z');
}
const centre = g => pol((g.r0+g.r1)/2, (g.a0+g.a1)/2);
function bbox(g){
  if (g.full) return {x0:-g.r1,x1:g.r1,y0:-g.r1,y1:g.r1};
  const pts = [];
  for (let i=0;i<=16;i++){ const a = g.a0+(g.a1-g.a0)*i/16; pts.push(pol(g.r1,a)); pts.push(pol(g.r0,a)); }
  const xs = pts.map(p=>p[0]), ys = pts.map(p=>p[1]);
  return {x0:Math.min(...xs), x1:Math.max(...xs), y0:Math.min(...ys), y1:Math.max(...ys)};
}
function vb(c,d,ring){
  if (!c || c==='RG'){ const s = RG1+85; return `${-s} ${-s} ${2*s} ${2*s}`; }
  let g = d ? regionsOf(c)[d] : wedge(c);
  if (ring) g = {r0:g.r0, r1:RG1+14, a0:g.a0, a1:g.a1};
  const b = bbox(g), pad = d ? 22 : 60;
  const size = Math.max(b.x1-b.x0, b.y1-b.y0) + 2*pad, cx = (b.x0+b.x1)/2, cy = (b.y0+b.y1)/2;
  return `${cx-size/2} ${cy-size/2} ${size} ${size}`;
}
function clampTo(n, g, m){
  let r = Math.hypot(n.x,n.y), th = Math.atan2(n.y,n.x);
  const lo = g.r0+m, hi = g.r1-m;
  r = lo>hi ? (g.r0+g.r1)/2 : Math.min(hi, Math.max(lo, r));
  if (!g.full){
    while (th < g.a0-PI) th += 2*PI;
    while (th > g.a0+PI) th -= 2*PI;
    const dth = Math.min((g.a1-g.a0)/2-0.01, m/Math.max(r,m));
    th = Math.min(g.a1-dth, Math.max(g.a0+dth, th));
  }
  n.x = r*Math.cos(th); n.y = r*Math.sin(th);
}

/* ---------- drawing ---------- */
const svg = d3.select('#svg').attr('viewBox', vb(null,null));
const nodeColor = n => n.kind==='activity' ? 'var(--muted)' : `var(${DIMS[n.theme].v})`;
const ringColor = n => n.bridge ? `var(${DIMS.ai.v})` : nodeColor(n);
function neighbours(id){
  const s = new Set([id]);
  graph.links.forEach(l => { const a=l.source.id, b=l.target.id; if (a===id||b===id){ s.add(a); s.add(b); } });
  return s;
}
/* Africa-wide and global entries in view are drawn inside the frame of the focused country or dimension, spread along the outer band */
function dimGeom(){ const g = zd ? regionsOf(zc)[zd==='advisory_ai'?'advisory':zd] : wedge(zc); return g; }
function ringNodes(){
  if (!graph || !zc || zc==='RG') return [];
  const fsn = focusSet();
  return graph.nodes.filter(n => isGlobal(n.cc) && (!fsn || fsn.keep.has(n.id)));
}
function ringShown(){ return ringNodes().length>0; }
function placeRing(){
  graph.nodes.forEach(n => { n.dx = n.x; n.dy = n.y; });
  if (!zc || zc==='RG') return;
  const g = dimGeom(), lo = g.a0+0.16, hi = g.a1-0.06;
  ['AF','GL'].forEach(k => {
    const list = ringNodes().filter(n => n.cc===k).sort((p,q) => p.ang-q.ang);
    const rr = (BAND[k].r0+BAND[k].r1)/2;
    list.forEach((n,i) => { const t = list.length===1 ? 0.5 : i/(list.length-1), ang = lo+(hi-lo)*t; [n.dx,n.dy] = pol(rr+((i%2)?10:-10), ang); });
  });
}
const px = n => n.dx!==undefined ? n.dx : n.x, py = n => n.dy!==undefined ? n.dy : n.y;
let focusOnly = true, curIsProfile = false, lastG = null;
/* Focus: when a country, dimension or the outer ring is chosen, keep only the entries in that focus plus the entries directly connected to them */
function focusSet(){
  if (!focusOnly || !zc) return null;
  const inFocus = n => zc==='RG' ? isGlobal(n.cc) : (n.cc===zc && (!zd || inDim(n,zd)));
  const foc = new Set(graph.nodes.filter(inFocus).map(n => n.id)), keep = new Set(foc);
  graph.links.forEach(l => { const a=l.source.id, b=l.target.id; if (foc.has(a) || foc.has(b)){ keep.add(a); keep.add(b); } });
  return {foc, keep};
}
const inView = n => !zc || zc==='RG' ? true : n.cc===zc;
function draw(){
  placeRing();
  svg.selectAll('*').remove();
  svg.classed('zoomed', !!zc);
  const defs = svg.append('defs');
  const gr = svg.append('g');
  // outer ring
  [['AF',DIMS && '--af-t','Africa-wide'],['GL','--gl-t','Global']].forEach(([k,tok,lab]) => {
    gr.append('path').attr('class','reg').attr('d', sector(BAND[k])).style('fill', `var(${tok})`)
      .on('click', () => goTo(zc==='RG' ? null : 'RG', null)).append('title').text(lab);
  });
  [['AF','Africa-wide'],['GL','Global']].forEach(([k]) => {
    const gz = (zc && zc!=='RG') ? dimGeom() : null, lp = gz ? pol(BAND[k].r1-8, gz.a0+0.045) : [0, -(BAND[k].r0+BAND[k].r1)/2+6];
    gr.append('text').attr('class','blabel').attr('x',lp[0]).attr('y',lp[1]).attr('text-anchor', gz ? 'start' : 'middle').attr('font-size',gz?16:22)
      .text(k==='AF' ? 'Africa-wide' : 'Global');
  });
  Object.keys(COUNTRIES).forEach(c => {
    const regs = regionsOf(c);
    Object.entries(regs).forEach(([d,g]) => {
      gr.append('path').attr('class','reg').attr('d', sector(g)).style('fill', `var(${DIMS[d].t})`)
        .on('click', () => { if (zc!==c) goTo(c,null); else if (zd!==d) goTo(c,d); else goTo(c,null); })
        .append('title').text(`${cname(c)}: ${DIMS[d].label}`);
    });
    gr.append('path').attr('class','outline').attr('d', sector(wedge(c)));
    if (zc!==c){
      const w = wedge(c), [lx,ly] = pol(RG1+36,(w.a0+w.a1)/2);
      gr.append('text').attr('class','clabel').attr('x',lx).attr('y',ly+8).attr('text-anchor','middle').attr('font-size',26).text(cname(c));
    }
    if (zc===c){
      Object.entries(regs).forEach(([d,g]) => {
        const [x,y] = pol(g.r1-13, (g.a0+g.a1)/2);
        gr.append('text').attr('class','rlabel').attr('x',x).attr('y',y).attr('text-anchor','middle')
          .attr('font-size', zd ? 12 : 15).style('fill', `var(${DIMS[d].v})`).text(DIMS[d].label);
      });
    }
  });
  const nb = selected ? neighbours(selected) : null;
  const fsn = focusSet();
  const vNodes = fsn ? graph.nodes.filter(n => fsn.keep.has(n.id)) : graph.nodes;
  const vLinks = fsn ? graph.links.filter(l => fsn.foc.has(l.source.id) || fsn.foc.has(l.target.id)) : graph.links;
  const fs = zc==='RG' ? 24 : zd ? 5.5 : 11;
  svg.append('g').selectAll('path').data(vLinks).join('path')
    .attr('class', l => `edge ${l.kind==='cross'?'cross':l.kind==='glob'?'glob':''} ${l.status==='proposed'?'proposed':''}`)
    .attr('d', l => l.kind==='cross'
      ? `M${px(l.source)},${py(l.source)} Q${(px(l.source)+px(l.target))*0.15},${(py(l.source)+py(l.target))*0.15} ${px(l.target)},${py(l.target)}`
      : `M${px(l.source)},${py(l.source)} L${px(l.target)},${py(l.target)}`)
    .classed('dim', l => nb && !(nb.has(l.source.id) && nb.has(l.target.id)))
    .classed('ghost-q', l => zc && zc!=='RG' && l.kind==='local' && l.source.cc!==zc)
    .append('title').text(l => `${l.role}${l.kind==='cross' ? (l.status==='proposed' ? ' (awaiting confirmation from the other country)' : ' (confirmed by both countries)') : ''}`);
  const gn = svg.append('g').selectAll('g').data(vNodes).join('g')
    .attr('class', n => 'node'+(n.status==='pending'?' pending':'')+(((zd && n.cc===zc && (n.kind==='activity'||inDim(n,zd))) || (zc && isGlobal(n.cc)) || (nb && nb.has(n.id))) ? ' lab':''))
    .attr('transform', n => `translate(${px(n)},${py(n)})`)
    .attr('tabindex',0).attr('role','button').attr('aria-label', n => `${n.name}, ${cname(n.cc)}`)
    .classed('dim', n => nb && !nb.has(n.id))
    .classed('ghost-q', n => (zc && zc!=='RG' && n.cc!==zc && !isGlobal(n.cc)) || (zd && n.kind!=='activity' && !inDim(n,zd) && n.cc===zc))
    .on('click', (ev,n) => { ev.stopPropagation(); selectNode(n.id); })
    .on('keydown', (ev,n) => { if (ev.key==='Enter'||ev.key===' '){ ev.preventDefault(); selectNode(n.id); } });
  gn.each(function(n,i){
    const g = d3.select(this), col = nodeColor(n), rc = ringColor(n);
    if (n.img){
      const id = 'cp'+i;
      const cp = defs.append('clipPath').attr('id',id);
      if (n.kind==='activity') cp.append('rect').attr('x',-n.r).attr('y',-n.r).attr('width',2*n.r).attr('height',2*n.r).attr('rx',5);
      else cp.append('circle').attr('r',n.r);
      if (n.kind==='activity') g.append('rect').attr('class','ring').attr('x',-n.r-2).attr('y',-n.r-2).attr('width',2*n.r+4).attr('height',2*n.r+4).attr('rx',7).style('stroke',rc);
      else g.append('circle').attr('class','ring').attr('r',n.r+2).style('stroke',rc);
      g.append('image').attr('href',n.img).attr('x',-n.r).attr('y',-n.r).attr('width',2*n.r).attr('height',2*n.r).attr('clip-path',`url(#${id})`).attr('preserveAspectRatio','xMidYMid slice');
    } else if (n.kind==='activity') g.append('rect').attr('class','shape').attr('x',-n.r).attr('y',-n.r).attr('width',2*n.r).attr('height',2*n.r).attr('transform','rotate(45)').style('fill',col).style('stroke', n.bridge ? rc : null).style('stroke-width', n.bridge ? 3 : null);
    else g.append('circle').attr('class','shape').attr('r',n.r).style('fill',col).style('stroke', n.bridge ? rc : null).style('stroke-width', n.bridge ? 3.5 : null);
    g.append('title').text(`${n.name} (${cname(n.cc)})`);
  });
  const nfs = n => (isGlobal(n.cc) && zc && zc!=='RG') ? (zd ? 9 : 13) : fs;
  gn.append('text').attr('class','nlabel').attr('font-size',nfs).attr('text-anchor','middle').attr('y', n => n.r+nfs(n)+4)
    .text(n => n.name.length>26 ? n.name.slice(0,24)+'…' : n.name);
}
function animate(){
  const quick = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  svg.transition().duration(quick?0:700).ease(d3.easeCubicInOut).attr('viewBox', vb(zc,zd,ringShown()));
}
function goTo(c,d){
  zc = c; zd = (c && c!=='RG') ? d : null; selected = null;
  draw(); animate(); renderNav(); renderPanel();
}
function selectNode(id){
  const n = graph.byId.get(id), target = isGlobal(n.cc) ? 'RG' : n.cc;
  selected = id;
  if (zc!==target){ zc = target; zd = null; }
  else if (zd && n.kind!=='activity' && !inDim(n,zd)) zd = null;
  draw(); animate(); renderNav(); renderPanel();
}

/* ---------- navigation and panel ---------- */
function renderFocusToggle(){
  const w = document.getElementById('focus-w'); if (!w) return;
  w.hidden = !zc;
  document.getElementById('focus-cb').checked = focusOnly;
}
function renderNav(){
  renderFocusToggle();
  const n1 = document.getElementById('qnav1'), n2 = document.getElementById('qnav2');
  n1.innerHTML = [[null,'All countries'], ...Object.entries(COUNTRIES).map(([k,v]) => [k,v.name]), ['RG','Africa-wide and global']]
    .map(([k,l]) => `<button class="qbtn" type="button" data-c="${k||''}" aria-pressed="${(zc||null)===k}">${l}</button>`).join('');
  n2.innerHTML = (zc && zc!=='RG') ? [[null,`Whole ${cname(zc)}`,'--muted'], ...Object.entries(DIMS).map(([k,d]) => [k,d.label,d.v])]
    .map(([k,l,v]) => `<button class="qbtn" type="button" data-d="${k||''}" aria-pressed="${(zd||null)===k}"><i style="background:var(${v})"></i>${l}</button>`).join('') : '';
}
const connections = id => graph.links.filter(l => l.source.id===id || l.target.id===id).map(l => ({other: l.source.id===id ? l.target : l.source, role: (l.target.id===id && FLIP[l.role]) ? FLIP[l.role] : l.role, kind:l.kind, status:l.status}));
const countIn = (c,d) => graph.nodes.filter(n => n.cc===c && n.kind!=='activity' && inDim(n,d)).length;
/* institutions only (actors); tools, projects and profiles are not counted */
const RDIMS = ['advisory','ai','governance'];
const instIn = (scopes,d) => graph.nodes.filter(n => scopes.includes(n.cc) && n.kind==='actor' && inDim(n,d)).length;
const instTiles = scopes => `<div class="counts">${RDIMS.map(k => `<div class="count" style="background:var(${DIMS[k].t})"><b>${instIn(scopes,k)}</b><span>${DIMS[k].label}</span></div>`).join('')}</div>`;
const instTotal = scopes => graph.nodes.filter(n => scopes.includes(n.cc) && n.kind==='actor').length;
const acts = c => graph.nodes.filter(n => n.cc===c && n.kind==='activity');
const crossCount = c => acts(c).filter(a => new Set(connections(a.id).map(x => x.other.theme).filter(Boolean)).size>1).length;
const item = n => `<li><button type="button" data-node="${esc(n.id)}">${esc(n.name)}<small>${esc(n.type)}${isGlobal(n.cc)?' · '+cname(n.cc):''}${n.status==='pending'?' · awaiting review':''}</small></button></li>`;

function renderPanel(){
  const el = document.getElementById('panel');
  if (selected){
    const n = graph.byId.get(selected), cons = connections(selected);
    const dm = n.theme ? DIMS[n.theme] : null;
    const touched = n.kind==='activity' ? [...new Set(cons.map(c => c.other.theme).filter(Boolean))] : [];
    const backTo = zd ? DIMS[zd].label : cname(zc);
    const whoText = n.kind==='profile' ? n.who : n.type;
    el.innerHTML = `
      <button class="btn ghost small" type="button" data-act="back" style="align-self:flex-start">← Back to ${esc(backTo)}</button>
      ${canEdit(n) ? `<button class="btn ghost small" type="button" data-edit="${esc(n.id)}" style="align-self:flex-start">Edit this entry</button>` : ''}
      ${n.img ? `<img class="pimg" src="${esc(n.img)}" alt="" style="border-color:var(${dm?dm.v:'--muted'})">` : ''}
      <div class="pillrow">
        <span class="chip">${esc(cname(n.cc))}</span>
        ${n.bridge ? `<span class="chip" style="border-color:var(${DIMS.ai.v})">Advisory and AI${n.kind==='activity' && n.type ? ' · '+esc(n.type) : ''}</span>` : dm ? `<span class="chip" style="border-color:var(${dm.v})">${dm.label}</span>` : `<span class="chip">${esc(n.type)}${touched.length>1?' · crosses '+touched.length+' dimensions':''}</span>`}
        ${n.status==='pending' ? '<span class="chip" style="border-color:var(--warn);color:var(--warn)">Awaiting review</span>' : ''}
      </div>
      <h2>${esc(n.name)}</h2>
      ${n.code ? `<p class="who-line" style="margin:-8px 0 0">ID ${esc(n.code)}</p>` : ''}
      <dl class="dl">
        ${n.kind!=='activity' && whoText ? `<dt>Who</dt><dd>${esc(whoText)}</dd>` : ''}
        <dt>What</dt><dd>${esc(n.what)||'<span class="muted">Not yet added</span>'}</dd>
        <dt>Where</dt><dd>${esc(n.where)||'<span class="muted">Not yet added</span>'}</dd>
        <dt>When</dt><dd>${esc(n.when)||'<span class="muted">Not yet added</span>'}</dd>
        <dt>Why</dt><dd>${esc(n.why)||'<span class="muted">Not yet added</span>'}</dd>
      </dl>
      ${(n.refs||[]).length ? `<div><h3>Links</h3><ul class="list linklist" style="margin-top:8px">${n.refs.map(r => safeUrl(r.url) ? `<li><a href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${esc(r.label)}</a></li>` : '').join('')}</ul></div>` : ''}
      ${cons.length ? `<div><h3>Connections</h3><ul class="list" style="margin-top:8px">${cons.map(c => `<li><button type="button" data-node="${esc(c.other.id)}">${esc(c.other.name)}<small>${esc(c.role)} · ${esc(cname(c.other.cc))}${c.other.theme?' · '+DIMS[c.other.theme].label:''}${c.status==='proposed'?' · awaiting confirmation':''}</small></button></li>`).join('')}</ul></div>`
                   : (n.kind==='profile' ? '' : '<p class="muted">No connections recorded yet.</p>')}`;
    return;
  }
  if (zc==='RG'){
    const af = graph.nodes.filter(n => n.cc==='AF'), gl = graph.nodes.filter(n => n.cc==='GL');
    el.innerHTML = `
      <button class="btn ghost small" type="button" data-act="back" style="align-self:flex-start">← All countries</button>
      <h2>Africa-wide and global players</h2>
      <p class="muted" style="margin:0">Organisations and initiatives that shape the regional work but sit above any one country. Lines show which country records they connect to.</p>
      <h3>Africa-wide: ${instTotal(['AF'])} institutions</h3>${instTiles(['AF'])}
      <ul class="list">${af.map(item).join('')}</ul>
      <h3>Global: ${instTotal(['GL'])} institutions</h3>${instTiles(['GL'])}
      <ul class="list">${gl.map(item).join('')}</ul>
      <p class="muted" style="margin:0">Counts include institutions only. Tools, projects and policies are not counted. An institution on the Advisory and AI boundary counts in both.</p>
      <button class="btn small" type="button" data-act="add" style="align-self:flex-start">Add an Africa-wide or global player</button>`;
    return;
  }
  if (zc && zd){
    const dm = DIMS[zd], items = graph.nodes.filter(n => n.cc===zc && inDim(n,zd));
    el.innerHTML = `
      <button class="btn ghost small" type="button" data-act="back" style="align-self:flex-start">← Back to ${esc(cname(zc))}</button>
      <h2><span class="muted" style="font-weight:400">${esc(cname(zc))} · </span><span style="color:var(${dm.v})">${dm.label}</span></h2>
      <p class="muted" style="margin:0">${dm.about}</p>
      <h3>${zd==='gender' ? 'Profiles' : 'Actors'} (${items.length})</h3>
      <ul class="list">${items.map(item).join('')}</ul>
      <button class="btn small" type="button" data-act="add" style="align-self:flex-start">Add to ${dm.label}</button>`;
    return;
  }
  if (zc){
    const a = acts(zc);
    el.innerHTML = `
      <button class="btn ghost small" type="button" data-act="back" style="align-self:flex-start">← All countries</button>
      <h2>${esc(cname(zc))}</h2>
      <p class="muted" style="margin:0">Women farmers and their communities sit at the centre, with advisory and AI around them and governance on the outside. Select a dimension to look closer.</p>
      <div class="counts">${Object.entries(DIMS).map(([k,d]) => `<button type="button" class="count" data-d="${k}" style="background:var(${d.t})"><b>${countIn(zc,k)}</b><span>${d.label}</span></button>`).join('')}</div>
      ${graph.nodes.some(n => n.cc===zc && n.bridge && n.kind!=='activity') ? '<p class="muted" style="margin:0">Institutions on the Advisory and AI boundary count in both.</p>' : ''}
      <p style="margin:0"><b>${a.length}</b> projects, policies and agreements, <b>${crossCount(zc)}</b> of which connect more than one dimension.</p>
      <h3>Projects and policies</h3>
      <ul class="list">${a.map(n => `<li><button type="button" data-node="${esc(n.id)}">${esc(n.name)}<small>${esc(n.type)} · ${connections(n.id).length} connections</small></button></li>`).join('')}</ul>
      <button class="btn small" type="button" data-act="add" style="align-self:flex-start">Add to ${esc(cname(zc))}</button>`;
    return;
  }
  el.innerHTML = `
    <h2>Four countries and a regional ring</h2>
    <p class="muted" style="margin:0">Each quarter is one country. Inside it, women farmers and their communities are at the centre, advisory and AI form the next layer, and governance is the outer layer. The outer ring holds Africa-wide and global players. Curved lines are links between countries.</p>
    <ul class="list">${Object.keys(COUNTRIES).map(c => `<li><button type="button" data-c="${c}"><b>${esc(cname(c))}</b>
      <span class="mini">${Object.entries(DIMS).map(([k,d]) => `<span><i class="sw" style="background:var(${d.v});width:9px;height:9px"></i> ${d.label} ${countIn(c,k)}</span>`).join('')}</span>
      <small>${acts(c).length} projects and policies, ${crossCount(c)} crossing dimensions</small></button></li>`).join('')}
      <li><button type="button" data-c="RG"><b>Africa-wide and global</b>
      <span class="mini">${RDIMS.map(k => `<span><i class="sw" style="background:var(${DIMS[k].v});width:9px;height:9px"></i> ${DIMS[k].label} ${instIn(['AF','GL'],k)}</span>`).join('')}</span>
      <small>${instTotal(['AF','GL'])} institutions (tools not counted)</small></button></li></ul>`;
}


/* ---------- messages ---------- */
let toastT;
function toast(msg){ const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4500); }
const say = (id, msg, ok) => { const el = $(id); el.textContent = msg || ''; el.classList.toggle('ok', !!ok); };
const niceErr = e => {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login/i.test(m)) return 'That email and password do not match.';
  if (/row-level security|permission denied/i.test(m)) return 'You do not have permission to do that. If you think you should, ask a project administrator.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Could not reach the database. Check your connection and try again.';
  return m;
};

/* ---------- sign in ---------- */
async function loadRole(){
  myRole = null; myUid = session ? session.user.id : null;
  if (session){
    const {data} = await sb.from('profiles').select('role').eq('id', myUid).maybeSingle();
    myRole = data ? data.role : null;
  }
  renderHeader();
}
function renderHeader(){
  const inn = !!session, contrib = inn && ['contributor','reviewer','admin'].includes(myRole), rev = inn && ['reviewer','admin'].includes(myRole);
  $('signin-btn').hidden = inn; $('signout-btn').hidden = !inn;
  $('add-btn').hidden = !contrib; $('mine-btn').hidden = !contrib; $('review-btn').hidden = !rev;
  $('who').innerHTML = inn ? `Signed in as ${esc(session.user.email)}${myRole ? ' · ' + esc(myRole) : ' · no role yet (ask an administrator to make you a contributor)'}` : '';
  const mine = rawRecords.filter(r => r.created_by===myUid && r.status!=='approved').length;
  $('mine-n').textContent = mine;
  const pend = rawRecords.filter(r => r.status==='pending').length + rawLinks.filter(l => l.status==='proposed').length;
  $('pend-n').textContent = pend;
}
async function refresh(){
  try { await loadData(); } catch(e){ $('panel').innerHTML = `<p class="bigerr">Could not load the map: ${esc(niceErr(e))}</p>`; return; }
  build(); draw(); renderNav(); renderPanel(); renderHeader();
}
$('signin-btn').onclick = () => { say('s-status',''); $('signin-dlg').showModal(); };
$('s-cancel').onclick = () => $('signin-dlg').close();
$('signin-form').addEventListener('submit', async ev => {
  ev.preventDefault(); say('s-status','Signing in…');
  const {error} = await sb.auth.signInWithPassword({email:$('s-email').value.trim(), password:$('s-pw').value});
  if (error){ say('s-status', niceErr(error)); return; }
  $('s-pw').value = ''; $('signin-dlg').close();
});
$('s-forgot').onclick = async () => {
  const email = $('s-email').value.trim();
  if (!email){ say('s-status','Type your email above first, then choose "Forgot your password?".'); return; }
  const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname});
  say('s-status', error ? niceErr(error) : 'If that email is registered, a reset link is on its way.', !error);
};
$('signout-btn').onclick = async () => { await sb.auth.signOut(); };
$('setpw-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  if ($('p1').value !== $('p2').value){ say('p-status','The two passwords differ.'); return; }
  if ($('p1').value.length < 10){ say('p-status','Use at least 10 characters.'); return; }
  const {error} = await sb.auth.updateUser({password:$('p1').value});
  if (error){ say('p-status', niceErr(error)); return; }
  $('p1').value = $('p2').value = ''; $('setpw-dlg').close(); toast('Password saved. You are signed in.');
});
// Invite and password-reset links arrive with a token in the address after the #.
async function handleLinkToken(){
  const h = new URLSearchParams(location.hash.replace(/^#/,''));
  const type = h.get('type'), at = h.get('access_token'), rt = h.get('refresh_token');
  if (h.get('error_description')){ toast(h.get('error_description').replace(/\+/g,' ')); history.replaceState(null,'',location.pathname); return false; }
  if (at && rt && (type==='invite' || type==='recovery')){
    const {error} = await sb.auth.setSession({access_token:at, refresh_token:rt});
    history.replaceState(null,'',location.pathname + location.search);
    if (error){ toast(niceErr(error)); return false; }
    return true;
  }
  return false;
}
sb.auth.onAuthStateChange((event, s) => {
  setTimeout(async () => {          // deferred: calling Supabase inside this callback can deadlock
    session = s; await loadRole(); await refresh();
  }, 0);
});

/* ---------- add form ---------- */
const addDlg = $('add-dlg'), revDlg = $('rev-dlg'), dataDlg = $('data-dlg'), mineDlg = $('mine-dlg');
let curBlob = null, curPrev = '', editId = null, editFrom = null;
const isStaff = () => !!session && ['reviewer','admin'].includes(myRole);
const canEdit = n => !!session && (isStaff() || (n.createdBy===myUid && n.status!=='approved'));
function setMode(edit){
  const h = document.querySelector('#add-dlg h2'); h.textContent = edit ? 'Edit entry' : 'Add to the map';
  $('f-submit').textContent = edit ? 'Save changes' : 'Submit for review';
  ['f-kind','f-country','f-theme','f-bridge'].forEach(id => $(id).disabled = edit);
  $('f-rel-w').dataset.edit = edit ? '1' : '';
}
function setPrev(){ $('f-prev').innerHTML = curPrev ? `<img src="${esc(curPrev)}" alt="Preview of the chosen image">` : ''; }
function syncForm(){
  const kind = $('f-kind').value, theme = $('f-theme').value, act = kind==='activity', g = !act && theme==='gender';
  const h = act ? HINTS.activity : HINTS[theme==='advisory_ai' ? 'advisory' : theme];
  $('f-theme-w').hidden = act;
  $('f-bridge-w').hidden = !act;
  $('f-type-w').hidden = g;
  $('f-who-w').hidden = !g;
  $('f-rel-w').hidden = !!editId;
  curIsProfile = g;
  if (!editId && lastG !== g){ lastG = g; fillRel(g); $('f-conns').innerHTML = ''; addConn(); }
  $('f-name-l').textContent = act ? 'Name of the project, policy or agreement' : g ? 'Title of the profile (a region or farming system)' : 'Name of the organisation';
  $('h-who').textContent = g ? h.who : '';
  $('h-who2').textContent = g ? h.extra : (act ? h.who : 'Examples: ' + h.who);
  $('h-what').textContent = 'Examples: ' + h.what;
  $('h-where').textContent = h.where; $('h-when').textContent = h.when; $('h-why').textContent = h.why;
  $('type-list').innerHTML = (act ? ['Project','Policy','Agreement','Investment'] : ['Public extension','NGO','Cooperative','Research','Enterprise','Innovation hub','Ministry','Regulator','Funder','Development partner']).map(t => `<option value="${t}">`).join('');
  $('f-type').placeholder = act ? 'Project, policy, agreement or investment' : 'e.g. NGO, university lab, ministry';
}
function addRef(label='', url=''){
  const box = $('f-refs'); if (box.children.length >= 10) return;
  const row = document.createElement('div'); row.className = 'refrow';
  row.innerHTML = `<input class="r-label" maxlength="60" placeholder="Label, e.g. Website" aria-label="Link label">
    <input class="r-url" type="url" maxlength="400" placeholder="https://" aria-label="Link web address">
    <button class="btn ghost small r-del" type="button" aria-label="Remove this link">Remove</button>`;
  row.querySelector('.r-label').value = label; row.querySelector('.r-url').value = url;
  box.appendChild(row);
}
let relOpts = '';
function fillRel(g){
  const groups = [...Object.keys(COUNTRIES), 'AF', 'GL'];
  relOpts = '<option value="">Choose a record</option>' + groups.map(c => {
    const rs = rawRecords.filter(r => r.scope===c && (g ? r.kind!=='profile' : true) && r.status==='approved');
    return rs.length ? `<optgroup label="${esc(cname(c))}">${rs.map(r => `<option value="${esc(r.id)}">${esc(r.name)}${r.code ? ' (' + esc(r.code) + ')' : ''}</option>`).join('')}</optgroup>` : '';
  }).join('');
}
function addConn(){
  const box = $('f-conns'); if (box.children.length >= 10) return;
  const row = document.createElement('div'); row.className = 'connrow';
  row.innerHTML = `<select class="c-rel" aria-label="Connected record">${relOpts}</select>
    <select class="c-role" aria-label="Relationship"></select>
    <button class="btn ghost small c-del" type="button" aria-label="Remove this connection">Remove</button>`;
  box.appendChild(row);
  const sel = row.querySelector('.c-rel'), rl = row.querySelector('.c-role');
  const setRoles = () => {
    const tr = rawRecords.find(x => x.id===sel.value), keep = rl.value;
    const list = curIsProfile ? FROM_PROFILE : (tr && tr.kind==='profile' ? TO_PROFILE : ROLES);
    rl.innerHTML = list.map(r => `<option>${r}</option>`).join('');
    if (list.includes(keep)) rl.value = keep;
  };
  sel.addEventListener('change', setRoles); setRoles();
}
function openAdd(){
  if (!session){ $('signin-dlg').showModal(); return; }
  editId = null; lastG = null; setMode(false);
  const opts = [...Object.entries(COUNTRIES).map(([k,v]) => [k,v.name]), ['AF','Africa-wide'], ['GL','Global']];
  $('f-country').innerHTML = opts.map(([k,l]) => `<option value="${k}">${l}</option>`).join('');
  const dflt = zc==='RG' ? 'AF' : (zc || 'KE'), dth = zd || 'advisory';
  $('add-form').reset();
  $('f-country').value = dflt; $('f-theme').value = dth; $('f-kind').value = 'actor';
  curBlob = null; curPrev = ''; setPrev(); fillRel(); $('f-imgurl').value = '';
  $('f-conns').innerHTML = ''; addConn(); $('f-refs').innerHTML = ''; addRef(); syncForm(); say('f-status','');
  $('f-submit').disabled = false;
  addDlg.showModal();
}
function openEdit(id){
  const r = rawRecords.find(x => x.id===id); if (!r) return;
  editId = id; setMode(true);
  const opts = [...Object.entries(COUNTRIES).map(([k,v]) => [k,v.name]), ['AF','Africa-wide'], ['GL','Global']];
  $('f-country').innerHTML = opts.map(([k,l]) => `<option value="${k}">${l}</option>`).join('');
  $('add-form').reset();
  $('f-country').value = r.scope; $('f-kind').value = r.kind==='activity' ? 'activity' : 'actor';
  if (r.dimension && r.kind!=='activity') $('f-theme').value = r.dimension;
  $('f-bridge').checked = r.kind==='activity' && r.dimension==='advisory_ai';
  syncForm();
  $('f-rel-w').hidden = true;      // connections are not changed when editing
  $('f-name').value = r.name||''; $('f-type').value = r.type||''; $('f-who').value = r.who||'';
  $('f-what').value = r.what||''; $('f-where').value = r.where_text||''; $('f-when').value = r.when_text||''; $('f-why').value = r.why||'';
  curBlob = null; curPrev = imgUrl(r.image_path); setPrev(); $('f-imgurl').value = '';
  $('f-refs').innerHTML = ''; (Array.isArray(r.refs) ? r.refs : []).forEach(x => addRef(x.label, x.url)); if (!$('f-refs').children.length) addRef();
  say('f-status',''); $('f-submit').disabled = false;
  addDlg.showModal();
}
function readImg(file){
  return new Promise((res,rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const S = 160, c = document.createElement('canvas'); c.width = c.height = S;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0,0,S,S);
      const m = Math.min(im.width,im.height); x.drawImage(im,(im.width-m)/2,(im.height-m)/2,m,m,0,0,S,S);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? res({blob:b, url:c.toDataURL('image/jpeg',.82)}) : rej(new Error('Could not read that image.')), 'image/jpeg', .82);
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that image.')); };
    im.src = url;
  });
}
$('add-btn').onclick = openAdd;
$('add-cancel').onclick = () => addDlg.close();
$('f-theme').onchange = syncForm; $('f-kind').onchange = syncForm;
$('f-addconn').onclick = addConn; $('f-addref').onclick = () => addRef();
$('f-refs').addEventListener('click', ev => { const b = ev.target.closest('.r-del'); if (!b) return; const box = $('f-refs'); if (box.children.length>1) b.closest('.refrow').remove(); else box.querySelectorAll('input').forEach(i => i.value=''); });
$('f-conns').addEventListener('click', ev => { const b = ev.target.closest('.c-del'); if (!b) return; const box = $('f-conns'); if (box.children.length>1) b.closest('.connrow').remove(); else box.querySelector('.c-rel').value = ''; });
$('f-imgfetch').onclick = async () => {
  const u = safeUrl($('f-imgurl').value.trim());
  if (!u || !u.startsWith('https://')){ say('f-status','Paste a full image address starting with https://'); return; }
  say('f-status','Fetching the image…');
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
    const res = await fetch(u, {mode:'cors', credentials:'omit', signal:ctl.signal}); clearTimeout(t);
    if (!res.ok) throw new Error('status ' + res.status);
    const blob = await res.blob();
    if (!/^image\/(png|jpeg|webp)$/.test(blob.type)){ say('f-status','That address is not a PNG, JPEG or WebP picture. Use the direct link to the image file.'); return; }
    if (blob.size > 8*1024*1024){ say('f-status','That image is too large (over 8 MB).'); return; }
    const r = await readImg(blob); curBlob = r.blob; curPrev = r.url; setPrev();
    $('f-img').value = ''; say('f-status','Image copied. Check the preview, then save the entry.', true);
  } catch(e){
    say('f-status','Could not copy that image. Many websites do not allow it. Save the picture to your computer and choose it with the file button instead.');
  }
};
$('f-img').onchange = async ev => {
  const f = ev.target.files[0]; curBlob = null; curPrev = ''; setPrev(); if (!f) return;
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)){ say('f-status','Please choose a PNG, JPEG or WebP image.'); ev.target.value=''; return; }
  try { const r = await readImg(f); curBlob = r.blob; curPrev = r.url; say('f-status',''); } catch(e){ say('f-status', e.message); }
  setPrev();
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random()*16|0; return (c==='x' ? r : (r&3|8)).toString(16); }));
$('add-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  const v = id => $(id).value.trim();
  const kind = v('f-kind'), theme = kind==='activity' ? ($('f-bridge').checked ? 'advisory_ai' : null) : v('f-theme'), g = theme==='gender';
  const refs = [...document.querySelectorAll('#f-refs .refrow')].map(r => ({label:r.querySelector('.r-label').value.trim(), url:safeUrl(r.querySelector('.r-url').value.trim())})).filter(x => x.url).map(x => ({label:(x.label||x.url).slice(0,60), url:x.url.slice(0,400)}));
  const rels = [...document.querySelectorAll('#f-conns .connrow')].map(r => ({to:r.querySelector('.c-rel').value, role:r.querySelector('.c-role').value})).filter((x,i,a) => x.to && a.findIndex(y => y.to===x.to && y.role===x.role)===i);
  $('f-submit').disabled = true; say('f-status','Saving…');
  let path = null;
  if (editId){
    const old = rawRecords.find(x => x.id===editId);
    try {
      if (curBlob){
        path = `${myUid}/${uuid()}.jpg`;
        const up = await sb.storage.from('node-images').upload(path, curBlob, {contentType:'image/jpeg', upsert:false});
        if (up.error) throw up.error;
      }
      const upd = {name:v('f-name'), type: g ? null : (v('f-type') || null), who: g ? (v('f-who') || null) : null,
        what: v('f-what') || null, where_text: v('f-where') || null, when_text: v('f-when') || null, why: v('f-why') || null, refs};
      if (path) upd.image_path = path;
      if (old && old.status==='rejected' && !isStaff()) upd.status = 'pending';   // resubmitting after a rejection
      const res = await sb.from('records').update(upd).eq('id', editId).select('id');
      if (res.error) throw res.error;
      if (!res.data.length){ if (path) sb.storage.from('node-images').remove([path]); throw new Error('Nothing was saved. You may not have review rights for that country and dimension.'); }
      if (path && old && old.image_path) sb.storage.from('node-images').remove([old.image_path]);
      const id = editId; addDlg.close(); toast('Changes saved.');
      await refresh(); if (revDlg.open){ renderReview(); renderApproved(); } if (mineDlg.open) renderMine();
      if (selected===id) renderPanel();
    } catch(e){ say('f-status', niceErr(e)); $('f-submit').disabled = false; }
    return;
  }
  try {
    if (curBlob){
      path = `${myUid}/${uuid()}.jpg`;
      const up = await sb.storage.from('node-images').upload(path, curBlob, {contentType:'image/jpeg', upsert:false});
      if (up.error) throw up.error;
    }
    const row = {scope:v('f-country'), kind: g ? 'profile' : kind, dimension: theme, name:v('f-name'),
      type: g ? null : (v('f-type') || null), who: g ? (v('f-who') || null) : null,
      what: v('f-what') || null, where_text: v('f-where') || null, when_text: v('f-when') || null, why: v('f-why') || null,
      image_path: path, refs, created_by: myUid};
    const ins = await sb.from('records').insert(row).select('id,code').single();
    if (ins.error){ if (path) sb.storage.from('node-images').remove([path]); throw ins.error; }
    let failed = 0;
    for (const r of rels){
      const l = await sb.from('links').insert({from_id:ins.data.id, to_id:r.to, relationship:r.role, created_by:myUid});
      if (l.error) failed++;
    }
    addDlg.close();
    toast(`Submitted as ${ins.data.code}. It will appear on the public map once a reviewer approves it.` + (failed ? ` ${failed} connection(s) could not be saved.` : ''));
    await refresh();
    goTo(isGlobal(row.scope) ? 'RG' : row.scope, null);
  } catch(e){ say('f-status', niceErr(e)); $('f-submit').disabled = false; }
});

/* ---------- my entries ---------- */
function renderMine(){
  const mine = rawRecords.filter(r => r.created_by===myUid && r.status!=='approved');
  $('mine-list').innerHTML = mine.length ? mine.map(r => `
    <div class="rq"><b>${esc(r.name)}</b>
      <span class="muted">${esc(r.code)} · ${esc(cname(r.scope))} · ${r.dimension ? DIMS[r.dimension].label : 'Project or policy'} · <b>${r.status==='pending' ? 'awaiting review' : 'not approved'}</b></span>
      <div class="dlg-actions"><button class="btn ghost small" type="button" data-edit="${esc(r.id)}">Edit</button><button class="btn ghost small" type="button" data-del="${esc(r.id)}">Delete</button></div>
    </div>`).join('') : '<p class="muted" style="margin:0">You have no entries waiting. Approved entries are on the map.</p>';
}
$('mine-btn').onclick = () => { renderMine(); say('m-status',''); mineDlg.showModal(); };
$('mine-close').onclick = () => mineDlg.close();
$('mine-list').addEventListener('click', async ev => {
  if (ev.target.dataset.edit){ openEdit(ev.target.dataset.edit); return; }
  const id = ev.target.dataset.del; if (!id) return;
  if (!confirm('Delete this entry? You can submit it again afterwards.')) return;
  const rec = rawRecords.find(r => r.id===id);
  const {data, error} = await sb.from('records').delete().eq('id', id).select('id');
  if (error){ say('m-status', niceErr(error)); return; }
  if (!data.length){ say('m-status','That entry could not be deleted (it may already be approved).'); return; }
  if (rec && rec.image_path) sb.storage.from('node-images').remove([rec.image_path]);
  await refresh(); renderMine(); say('m-status','Deleted.', true);
});

/* ---------- review ---------- */
function renderReview(){
  const pend = rawRecords.filter(r => r.status==='pending');
  const pl = graph.links.filter(l => l.kind==='cross' && l.status==='proposed');
  const lbl = r => r.dimension ? DIMS[r.dimension].label : 'Project or policy';
  $('rev-list').innerHTML = pend.length ? pend.map(r => `
    <div class="rq"><b>${esc(r.name)}</b>
      <span class="muted">${esc(r.code)} · ${esc(cname(r.scope))} · ${esc(lbl(r))}${r.type ? ' · ' + esc(r.type) : ''}${r.created_by===myUid ? ' · your own entry' : ''}</span>
      <span>${esc(r.what)}</span>
      <span class="muted">${(r.refs||[]).map(x => safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.label)}</a>` : '').join(' · ')}</span>
      <div class="dlg-actions"><button class="btn ghost small" type="button" data-edit="${esc(r.id)}">Edit</button><button class="btn ghost small" type="button" data-rej="${esc(r.id)}">Reject</button><button class="btn small" type="button" data-app="${esc(r.id)}">Approve</button></div>
    </div>`).join('') : '<p class="muted" style="margin:0">Nothing is waiting for review.</p>';
  $('lnk-list').innerHTML = pl.length ? pl.map(l => {
    const s = l.source, t = l.target;
    return `<div class="rq"><b>${esc(s.name)} (${esc(cname(s.cc))}) ↔ ${esc(t.name)} (${esc(cname(t.cc))})</b>
      <span class="muted">${esc(l.role)}. Each country keeps its own record. The link becomes confirmed when a reviewer for ${esc(cname(t.cc))} agrees.</span>
      <div class="dlg-actions"><button class="btn ghost small" type="button" data-lrej="${esc(l.id)}">Remove</button><button class="btn small" type="button" data-conf="${esc(l.id)}">Confirm for ${esc(cname(t.cc))}</button></div></div>`;
  }).join('') : '<p class="muted" style="margin:0">No links are waiting.</p>';
}
function renderApproved(){
  const q = $('rev-q').value.trim().toLowerCase();
  const all = rawRecords.filter(r => r.status==='approved' && (!q || `${r.name} ${r.code} ${cname(r.scope)}`.toLowerCase().includes(q)));
  $('app-list').innerHTML = (all.length ? all.slice(0,50).map(r => `
    <div class="rq"><div class="row"><b style="flex:1">${esc(r.name)}</b><button class="btn ghost small" type="button" data-edit="${esc(r.id)}">Edit</button></div>
      <span class="muted">${esc(r.code)} · ${esc(cname(r.scope))} · ${r.dimension ? DIMS[r.dimension].label : 'Project or policy'}</span></div>`).join('') + (all.length>50 ? `<p class="muted" style="margin:0">Showing 50 of ${all.length}. Type to narrow the list.</p>` : '') : '<p class="muted" style="margin:0">No approved entries match.</p>');
}
$('rev-q').oninput = renderApproved;
$('app-list').addEventListener('click', ev => { if (ev.target.dataset.edit) openEdit(ev.target.dataset.edit); });
$('review-btn').onclick = () => { renderReview(); $('rev-q').value = ''; renderApproved(); say('r-status',''); revDlg.showModal(); };
$('rev-close').onclick = () => revDlg.close();
const NO_RIGHTS = 'Nothing changed. You may not have review rights for that country and dimension.';
$('rev-list').addEventListener('click', async ev => {
  if (ev.target.dataset.edit){ openEdit(ev.target.dataset.edit); return; }
  const ap = ev.target.dataset.app, rj = ev.target.dataset.rej, id = ap || rj; if (!id) return;
  let q = sb.from('records').update({status: ap ? 'approved' : 'rejected'}).eq('id', id);
  const {data, error} = await q.select('id');
  if (error){ say('r-status', niceErr(error)); return; }
  if (!data.length){ say('r-status', NO_RIGHTS); return; }
  await refresh(); renderReview(); renderApproved(); say('r-status', ap ? 'Approved. It is now public.' : 'Rejected. The contributor can see it in My entries and delete it.', true);
});
$('lnk-list').addEventListener('click', async ev => {
  const cf = ev.target.dataset.conf, rm = ev.target.dataset.lrej, id = cf || rm; if (!id) return;
  const {data, error} = cf ? await sb.from('links').update({status:'confirmed'}).eq('id', id).select('id')
                           : await sb.from('links').delete().eq('id', id).select('id');
  if (error){ say('r-status', niceErr(error)); return; }
  if (!data.length){ say('r-status', NO_RIGHTS); return; }
  await refresh(); renderReview(); say('r-status', cf ? 'Link confirmed.' : 'Link removed.', true);
});

/* ---------- open data ---------- */
const VIEWS = {actors:'export_actors', activities:'export_activities', relationships:'export_relationships'};
const csvCell = v => { v = v===true ? 'yes' : v===false ? 'no' : String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"'+v.replace(/"/g,'""')+'"' : v; };
const toCsv = rows => { const cols = rows.length ? Object.keys(rows[0]) : []; return [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\r\n'); };
const dataCache = {};
async function getTable(kind){ if (!dataCache[kind]) dataCache[kind] = await fetchAll(() => sb.from(VIEWS[kind]).select('*')); return dataCache[kind]; }
const scopeName = () => { const s = $('d-country').value; return s ? cname(s) : ''; };
function filtered(kind, rows){ const s = scopeName(); if (!s) return rows; return rows.filter(r => kind==='relationships' ? (r.from_country_or_scope===s || r.to_country_or_scope===s) : r.country_or_scope===s); }
async function renderData(){
  const kind = $('d-table').value; say('d-status','Loading…');
  try {
    const rows = filtered(kind, await getTable(kind)), cols = rows.length ? Object.keys(rows[0]) : [];
    $('d-tbl').innerHTML = rows.length ? `<table><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td title="${esc(r[c])}">${esc(r[c]===true?'yes':r[c]===false?'no':r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="muted" style="padding:12px;margin:0">No approved records yet.</p>';
    say('d-status', `${rows.length} row${rows.length===1?'':'s'}.`, true);
  } catch(e){ say('d-status', niceErr(e)); }
}
function saveCsv(name, text){
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob(['\ufeff'+text], {type:'text/csv;charset=utf-8'}));
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = () => new Date().toISOString().slice(0,10);
$('data-btn').onclick = () => {
  Object.keys(dataCache).forEach(k => delete dataCache[k]);
  $('d-country').innerHTML = '<option value="">All</option>' + [...Object.entries(COUNTRIES).map(([k,v]) => [k,v.name]), ['AF','Africa-wide'], ['GL','Global']].map(([k,l]) => `<option value="${k}">${l}</option>`).join('');
  renderData(); dataDlg.showModal();
};
$('d-table').onchange = renderData; $('d-country').onchange = renderData;
$('d-close').onclick = () => dataDlg.close();
$('d-dl').onclick = async () => { try { const k = $('d-table').value; saveCsv(`metis_${k}_${stamp()}.csv`, toCsv(filtered(k, await getTable(k)))); } catch(e){ say('d-status', niceErr(e)); } };
$('d-all').onclick = async () => { try { for (const k of Object.keys(VIEWS)){ saveCsv(`metis_${k}_${stamp()}.csv`, toCsv(await getTable(k))); await new Promise(r => setTimeout(r, 300)); } } catch(e){ say('d-status', niceErr(e)); } };

/* ---------- wiring ---------- */
['qnav1','qnav2'].forEach(id => $(id).addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (id==='qnav1') goTo(b.dataset.c || null, null);
  else goTo(zc, b.dataset.d || null);
}));
$('panel').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.edit) openEdit(b.dataset.edit);
  else if (b.dataset.node) selectNode(b.dataset.node);
  else if (b.dataset.act==='add') openAdd();
  else if (b.dataset.act==='back'){
    if (selected){ selected = null; draw(); renderPanel(); }
    else if (zd) goTo(zc,null);
    else goTo(null,null);
  }
  else if (b.dataset.d) goTo(zc, b.dataset.d);
  else if (b.dataset.c) goTo(b.dataset.c, null);
});
svg.on('click', () => { if (selected){ selected = null; draw(); renderPanel(); } });

(async function start(){
  const fromLink = await handleLinkToken();
  const {data} = await sb.auth.getSession();
  session = data.session; await loadRole();
  renderNav();
  await refresh();
  if (fromLink && session){ say('p-status',''); $('setpw-dlg').showModal(); }
})();

(function(){ const cb = document.getElementById('focus-cb'); if (cb) cb.addEventListener('change', () => { focusOnly = cb.checked; draw(); }); })();

/* ---------- search ---------- */
(function(){
  const q = document.getElementById('map-q'), out = document.getElementById('map-sr');
  if (!q) return;
  const hay = n => `${n.name} ${n.code||''} ${n.type} ${n.what} ${n.where} ${n.who} ${n.why} ${n.when} ${cname(n.cc)} ${n.theme?DIMS[n.theme].label:'project policy'}${n.bridge?' advisory ai both':''}`.toLowerCase();
  function run(){
    const t = q.value.trim().toLowerCase();
    if (!t || !graph){ out.hidden = true; out.innerHTML = ''; return; }
    const words = t.split(/\s+/);
    const hits = graph.nodes.filter(n => { const h = hay(n); return words.every(w => h.includes(w)); })
      .sort((a,b) => (b.name.toLowerCase().includes(t)) - (a.name.toLowerCase().includes(t)) || a.name.localeCompare(b.name));
    out.hidden = false;
    out.innerHTML = hits.length
      ? `<p class="muted" style="margin:0 0 6px">${hits.length} found${hits.length>15?', showing 15':''}</p><ul class="list">${hits.slice(0,15).map(n => `<li><button type="button" data-hit="${esc(n.id)}">${esc(n.name)}<small>${esc(cname(n.cc))} · ${n.bridge ? 'Advisory and AI' : n.theme ? DIMS[n.theme].label : 'Project or policy'}${n.type?' · '+esc(n.type):''}</small></button></li>`).join('')}</ul>`
      : '<p class="muted" style="margin:0">Nothing matches. Try a shorter word.</p>';
  }
  q.addEventListener('input', run);
  q.addEventListener('keydown', ev => { if (ev.key==='Escape'){ q.value=''; run(); } });
  out.addEventListener('click', ev => { const b = ev.target.closest('[data-hit]'); if (!b) return; selectNode(b.dataset.hit); q.value=''; run(); });
})();
