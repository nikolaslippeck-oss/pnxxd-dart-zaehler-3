/* Spiellogik X01. Der Stand wird immer aus den gespeicherten Aufnahmen neu berechnet. */
const Game = (() => {
  const pts = d => d.n * d.m;
  const label = d => !d.n ? 'Daneben' : d.n === 25 ? (d.m === 2 ? 'Bull' : '25') : ['', '', 'D', 'T'][d.m] + d.n;

  function play(rem, darts, out) {
    let r = rem, used = 0, bust = false, win = false;
    for (const d of darts) {
      if (bust || win) break;
      used++; r -= pts(d);
      const okOut = out === 'single' || d.m === 2 || (out === 'master' && d.m === 3);
      if (r === 0 && okOut) win = true;
      else if (r < 0 || r === 0 || (r === 1 && out !== 'single')) bust = true;
    }
    return {rem: bust ? rem : r, used, bust, win, sum: bust ? 0 : rem - r};
  }

  function replay(s, visits) {
    const P = s.players.map(name => ({name, rem: s.start, legs: 0, darts: 0, pts: 0, last: null, c180: 0, high: 0, finish: 0}));
    let leg = 0, turn = 0, winner = -1, n = 0;
    const who = () => (leg + turn) % P.length;
    const count = (p, v, r, done) => {
      p.darts += r.win ? r.used : done ? 3 : r.used; p.pts += r.sum;
      if (done || v.d.length === 3 || r.win) { if (r.sum === 180) p.c180++; p.high = Math.max(p.high, r.sum); }
    };
    for (; n < visits.length && visits[n] && visits[n].done; n++) {
      const v = visits[n], p = P[who()], r = play(p.rem, v.d, s.out);
      count(p, v, r, true); p.last = {sum: r.sum, bust: r.bust};
      if (r.win) {
        p.legs++; p.finish = Math.max(p.finish, r.sum);
        if (p.legs >= s.legs) { winner = who(); p.rem = 0; return fin(P, winner, n + 1, null, winner, leg); }
        P.forEach(q => { q.rem = s.start; q.last = null; }); leg++; turn = 0;
      } else { p.rem = r.rem; turn++; }
    }
    const cur = who(), p = P[cur], v = visits[n] || {d: []}, r = play(p.rem, v.d, s.out), start = p.rem;
    count(p, v, r, false); p.rem = r.rem;
    if (r.win && p.legs + 1 >= s.legs) winner = cur;
    return fin(P, cur, n, {d: v.d, ...r, start}, winner, leg);
  }
  const fin = (P, cur, n, visit, winner, leg) => {
    P.forEach(p => p.avg = p.darts ? p.pts / p.darts * 3 : 0);
    return {players: P, cur, n, visit, winner, leg};
  };

  /* Finish-Vorschlag mit höchstens k Pfeilen */
  const ALL = []; for (let m = 3; m >= 1; m--) for (let n = 20; n >= 1; n--) ALL.push({n, m}); ALL.push({n:25,m:2},{n:25,m:1});
  const LAST = [20,16,8,18,12,10,4,2,14,6,9,7,5,3,1,11,13,15,17,19].map(n => ({n, m:2})); LAST.splice(8, 0, {n:25,m:2});
  const cost = d => d.m === 3 ? 3 + (20 - d.n) * .12 : d.m === 1 ? (d.n === 25 ? 2.5 : 1 + (20 - d.n) * .01) : d.n === 25 ? 5 : 3.5;
  function checkout(rem, k, out) {
    if (rem < 1 || rem > 180 || k < 1) return null;
    const ends = out === 'double' ? LAST : out === 'master' ? [...LAST, ...ALL.filter(d => d.m === 3)] : [...ALL.filter(d => d.m === 1), ...LAST, ...ALL.filter(d => d.m === 3)];
    let best = null;
    const add = (list, c) => { if (!best || c < best.c) best = {list, c}; };
    for (let len = 1; len <= k; len++) {
      ends.forEach((e, ei) => {
        const left = rem - pts(e), ec = ei * .22;
        if (len === 1) { if (left === 0) add([e], ec); return; }
        if (left <= 0) return;
        for (const a of ALL) {
          const l2 = left - pts(a); if (l2 < 0) continue;
          if (len === 2) { if (l2 === 0) add([a, e], cost(a) + ec); continue; }
          if (l2 === 0) continue;
          for (const b of ALL) if (pts(b) === l2 && pts(a) >= pts(b)) add([a, b, e], cost(a) + cost(b) + ec);
        }
      });
      if (best) break;
    }
    return best && best.list;
  }
  return {pts, label, play, replay, checkout};
})();
if (typeof module !== 'undefined') module.exports = Game;
