// Downloads free CC0 PBR textures from Poly Haven (https://polyhaven.com, CC0 — no attribution required, credited anyway)
// into game/tex/, picking the most-downloaded match for each game surface. Writes game/tex/manifest.json.
// Run in CI (GitHub Actions) — needs internet. Usage: node scripts/fetch-textures.mjs [resolution=2k]
import fs from "node:fs"; import path from "node:path";
const RES = process.argv[2] || "2k", OUT = path.resolve("game/tex"), API = "https://api.polyhaven.com";
const UA = { "user-agent": "LastOutpost-build/1.0 (texture fetch for game build)" };
// surface -> scoring rules. include: words that should appear in id/name/tags/categories; exclude: words that disqualify.
const SLOTS = {
  ground:  { inc: ["brown_mud", "mud", "forest_ground", "dirt", "soil", "ground"], cat: ["terrain"], exc: ["aerial", "snow", "beach", "sand", "rock_face", "cliff", "moss", "red", "grass", "leaves"] },
  asph:    { inc: ["asphalt", "road"], cat: ["asphalt", "road"], exc: ["aerial", "marking", "line"] },
  conc:    { inc: ["concrete_wall", "concrete"], cat: ["concrete"], exc: ["floor", "tiles", "aerial", "pavement"] },
  floor:   { inc: ["concrete_floor", "floor", "garage"], cat: ["concrete", "floor"], exc: ["wood", "tile", "carpet", "marble"] },
  brick:   { inc: ["red_brick", "brick_wall", "brick"], cat: ["brick"], exc: ["white", "painted", "floor", "pavement"] },
  plaster: { inc: ["plaster", "painted_plaster", "stucco"], cat: ["plaster"], exc: ["brick", "floor"] },
  bldg:    { inc: ["concrete_wall", "wall", "facade"], cat: ["wall", "concrete"], exc: ["brick", "wood", "tile", "floor"] },
  roof:    { inc: ["tar", "bitumen", "roof", "concrete_floor", "concrete"], cat: ["roofing", "concrete"], exc: ["thatch", "clay", "slate", "tile", "shingle", "wood", "wall", "brick"] },
  planks:  { inc: ["painted_planks", "weathered_planks", "old_planks", "wood_planks", "planks", "plank"], cat: ["wood"], exc: ["floor", "parquet", "herringbone", "aerial", "table"] },
  rock:    { inc: ["rock_face", "cliff_side", "rocky_cliff", "rock_wall", "rock"], cat: ["rock", "terrain"], exc: ["aerial", "pebbles", "sand", "snow", "floor", "brick", "tiles", "moss"] },
  snow:    { inc: ["snow_field", "snow"], cat: ["terrain"], exc: ["aerial", "rock", "brick", "mud"] },
  sand:    { inc: ["burlap", "jute", "hessian", "sack", "canvas", "coarse"], cat: ["fabric"], exc: ["leather", "carpet", "pattern", "lace", "velvet", "denim", "denmin", "jeans", "silk", "knit", "wool", "floral", "print"] },
};
const j = async (u) => { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(u + " " + r.status); return r.json(); };
const all = await j(`${API}/assets?t=textures`);
fs.mkdirSync(OUT, { recursive: true });
const man = { source: "Poly Haven (polyhaven.com) — CC0", resolution: RES, fetched: new Date().toISOString(), tex: {} }, used = new Set();
for (const [slot, rule] of Object.entries(SLOTS)) {
  const ranked = Object.entries(all).map(([id, a]) => {
    const hay = [id, a.name || "", ...(a.tags || []), ...(a.categories || [])].join(" ").toLowerCase();
    if (rule.exc.some((w) => hay.includes(w))) return null;
    let sc = 0; rule.inc.forEach((w, i) => { if (id.includes(w)) sc += 40 - i * 4; else if (hay.includes(w)) sc += 12 - i; });
    if ((a.categories || []).some((c) => rule.cat.includes(c))) sc += 15;
    if (!sc) return null;
    return { id, a, sc: sc + Math.log10(1 + (a.download_count || 0)) * 6 };
  }).filter(Boolean).sort((x, y) => y.sc - x.sc);
  let done = false;
  for (const c of ranked.slice(0, 8)) {
    if (used.has(c.id)) continue;
    try {
      const f = await j(`${API}/files/${c.id}`);
      const D = f.Diffuse || f.diffuse || f.diff, N = f.nor_gl || f.Normal || f.normal, Rg = f.Rough || f.rough || f.roughness, Dp = f.Displacement || f.disp || f.displacement;
      const du = D && D[RES] && (D[RES].jpg || D[RES].png), nu = N && N[RES] && (N[RES].jpg || N[RES].png);
      if (!du || !nu) continue;
      const ext = (u) => (u.url.endsWith(".png") ? ".png" : ".jpg");
      const pick = (M) => M && M[RES] && (M[RES].jpg || M[RES].png), ru = pick(Rg), pu = pick(Dp);
      const dn = `${slot}_diff${ext(du)}`, nn = `${slot}_nor${ext(nu)}`, rn = ru && `${slot}_rough${ext(ru)}`, pn = pu && `${slot}_disp${ext(pu)}`;
      for (const [u, n] of [[du.url, dn], [nu.url, nn], ...(ru ? [[ru.url, rn]] : []), ...(pu ? [[pu.url, pn]] : [])]) { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error("dl " + r.status); fs.writeFileSync(path.join(OUT, n), Buffer.from(await r.arrayBuffer())); }
      const dims = c.a.dimensions; // mm [w,h]
      man.tex[slot] = { id: c.id, name: c.a.name, url: `https://polyhaven.com/a/${c.id}`, diff: dn, nor: nn, rough: rn || null, disp: pn || null, m: dims ? Math.max(.3, dims[0] / 1000) : 2, adj: 1 };
      used.add(c.id); done = true; console.log(`${slot}: ${c.id} (${c.a.name}) ${dims ? dims.join("x") + "mm" : ""}`); break;
    } catch (e) { console.log(`${slot}: skip ${c.id} — ${e.message}`); }
  }
  if (!done) console.log(`${slot}: no match, keeping procedural texture`);
}
// custom texture sets made for the game (game/tex-custom): copied in as-is
try { const CD = path.resolve("game/tex-custom"), cj = JSON.parse(fs.readFileSync(path.join(CD, "custom.json"), "utf8"));
  for (const [k, e] of Object.entries(cj)) { for (const f of [e.diff, e.nor, e.rough, e.disp].filter(Boolean)) fs.copyFileSync(path.join(CD, f), path.join(OUT, f)); man.tex[k] = e; console.log(`${k}: custom ${e.name}`); } } catch (e) { console.log("no custom textures:", e.message); }
// optional manual overrides: scripts/texture-overrides.json { slot: { id?, adj? } } applied on next run / adj applied now
try { const ov = JSON.parse(fs.readFileSync("scripts/texture-overrides.json", "utf8")); for (const [k, o] of Object.entries(ov)) if (man.tex[k] && o.adj) man.tex[k].adj = o.adj; } catch {}
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(man, null, 1));
fs.writeFileSync(path.join(OUT, "CREDITS.txt"), "High-resolution textures from Poly Haven (https://polyhaven.com), released under CC0.\n\n" + Object.entries(man.tex).map(([k, t]) => `${k}: ${t.name} — ${t.url}`).join("\n") + "\n");
console.log("textures:", Object.keys(man.tex).length);
