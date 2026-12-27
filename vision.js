/* Pfeilerkennung per Bildvergleich. Läuft komplett auf dem Gerät.
   Koordinaten der Scheibe in Millimetern: x nach rechts, y nach unten, Bull = 0,0. */
const Vision = (() => {
  const ORDER = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  const R = {bull:6.35, ring25:15.9, t1:99, t2:107, d1:162, d2:170};
  // Vier Kalibrierpunkte: Außendraht des Doppelrings an 20|1, 6|10, 3|19, 11|14
  const pol = (r, deg) => { const a = deg*Math.PI/180; return [r*Math.sin(a), -r*Math.cos(a)]; };
  const ANCHORS = [9, 99, 189, 279].map(a => pol(R.d2, a));

  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i+1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-12) return null;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = 0; r < n; r++) if (r !== i) {
        const f = A[r][i]/A[i][i];
        if (f) { for (let c = i; c < n; c++) A[r][c] -= f*A[i][c]; b[r] -= f*b[i]; }
      }
    }
    return b.map((v, i) => v/A[i][i]);
  }
  function homography(src, dst) {
    const A = [], b = [];
    src.forEach(([x, y], i) => {
      const [u, v] = dst[i];
      A.push([x,y,1,0,0,0,-u*x,-u*y]); b.push(u);
      A.push([0,0,0,x,y,1,-v*x,-v*y]); b.push(v);
    });
    const h = solve(A, b);
    return h && [...h, 1];
  }
  const apply = (h, x, y) => {
    const w = h[6]*x + h[7]*y + h[8];
    return [(h[0]*x+h[1]*y+h[2])/w, (h[3]*x+h[4]*y+h[5])/w];
  };

  /* Wertung eines Punkts; edge = Abstand zum nächsten Draht in mm */
  function score(x, y) {
    const r = Math.hypot(x, y), deg = (Math.atan2(x, -y)*180/Math.PI + 360) % 360;
    const n = ORDER[Math.floor(((deg + 9) % 360)/18)];
    const ring = Math.min(...[R.bull,R.ring25,R.t1,R.t2,R.d1,R.d2].map(q => Math.abs(q - r)));
    const a = (deg + 9) % 18, side = r*Math.sin(Math.min(a, 18 - a)*Math.PI/180);
    const edge = r > R.ring25 && r < R.d2 ? Math.min(ring, side) : ring;
    if (r > R.d2) return {n:0, m:0, edge};
    if (r <= R.bull) return {n:25, m:2, edge};
    if (r <= R.ring25) return {n:25, m:1, edge};
    const m = r >= R.t1 && r <= R.t2 ? 3 : r >= R.d1 ? 2 : 1;
    return {n, m, edge};
  }

  /* ---------- Scheibe automatisch finden ----------
     1. Stellen suchen, an denen Rot und Grün aneinanderstoßen (Segmentgrenzen der Ringe)
     2. Ellipse durch den Doppelring legen, Segmentgrenzen durchzählen
     3. Netz an Hunderten Farbkanten ausrichten, genauer als ein Pixel */
  const RG = [[1.45,30,1.12,8],[1.25,18,1.05,5],[1.8,45,1.25,14]];       // Schwellen: normal, blass/dunkel, kräftig
  const isRed=(r,g,b,t)=>r>t[0]*g&&r>t[0]*b*.95&&r-g>t[1];
  const isGrn=(r,g,b,t)=>g>t[2]*r&&g>b*.98&&g-r>t[3];

  function shrink(im, W, H, f) {
    const w=(W/f)|0,h=(H/f)|0,o=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){let r=0,g=0,b=0,n=0;
      for(let v=(y*f)|0;v<((y+1)*f|0);v++)for(let u=(x*f)|0;u<((x+1)*f|0);u++){const i=(v*W+u)*4;r+=im[i];g+=im[i+1];b+=im[i+2];n++;}
      const j=(y*w+x)*4;o[j]=r/n;o[j+1]=g/n;o[j+2]=b/n;o[j+3]=255;}
    return{d:o,w,h};
  }
  function dilate(M,w,h,k){
    const T=new Uint8Array(w*h),O=new Uint8Array(w*h);
    for(let y=0;y<h;y++){let c=-1e9;for(let x=0;x<w;x++){if(M[y*w+x])c=x;if(x-c<=k)T[y*w+x]=1;}c=1e9;for(let x=w-1;x>=0;x--){if(M[y*w+x])c=x;if(c-x<=k)T[y*w+x]=1;}}
    for(let x=0;x<w;x++){let c=-1e9;for(let y=0;y<h;y++){if(T[y*w+x])c=y;if(y-c<=k)O[y*w+x]=1;}c=1e9;for(let y=h-1;y>=0;y--){if(T[y*w+x])c=y;if(c-y<=k)O[y*w+x]=1;}}
    return O;
  }
  function spots(A,w,h){
    const S=new Uint8Array(w*h),st=[],out=[];
    for(let p0=0;p0<w*h;p0++)if(A[p0]&&!S[p0]){S[p0]=1;st.push(p0);let n=0,sx=0,sy=0;
      while(st.length){const p=st.pop(),x=p%w,y=(p/w)|0;n++;sx+=x;sy+=y;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const u=x+dx,v=y+dy,q=v*w+u;if(u>=0&&v>=0&&u<w&&v<h&&A[q]&&!S[q]){S[q]=1;st.push(q);}}}
      if(n>=3)out.push([sx/n,sy/n,n]);}
    return out;
  }
  /* Ellipse durch 5 Punkte: Mittelpunkt und Form */
  function ellipse(p){
    let mx=0,my=0;for(const q of p){mx+=q[0];my+=q[1];}mx/=5;my/=5;
    let sc=0;for(const q of p)sc+=Math.hypot(q[0]-mx,q[1]-my);sc=sc/5||1;
    const v=solve(p.map(q=>{const x=(q[0]-mx)/sc,y=(q[1]-my)/sc;return[x*x,x*y,y*y,x,y];}),[1,1,1,1,1]);
    if(!v)return null;let[a,b,c,d,e]=v;const D=4*a*c-b*b;if(!(D>1e-9))return null;
    const cx=(b*e-2*c*d)/D,cy=(b*d-2*a*e)/D,k=1+a*cx*cx+b*cx*cy+c*cy*cy;if(!(a/k>0))return null;
    // (x-c)^T M (x-c) = 1, M positiv
    const A=a/k/sc/sc,B=b/2/k/sc/sc,C=c/k/sc/sc,tr=A+C,de=A*C-B*B;if(!(de>0))return null;
    const q=Math.sqrt(Math.max(0,tr*tr/4-de)),r1=1/Math.sqrt(tr/2+q),r2=1/Math.sqrt(tr/2-q);
    return{x:cx*sc+mx,y:cy*sc+my,A,B,C,r1,r2};
  }
  /* symmetrische Wurzel: bildet den Einheitskreis ohne Verdrehung auf die Ellipse ab */
  function unround(E){const de=Math.sqrt(E.A*E.C-E.B*E.B),t=Math.sqrt(E.A+E.C+2*de),a=(E.A+de)/t,b=E.B/t,c=(E.C+de)/t,d=a*c-b*b;return[c/d,-b/d,a/d];}

  function fitH(pairs){   // Punktpaare Scheibe -> Bild, kleinste Quadrate
    let mx=0,my=0;for(const p of pairs){mx+=p[2];my+=p[3];}mx/=pairs.length;my/=pairs.length;let sc=0;for(const p of pairs)sc+=Math.hypot(p[2]-mx,p[3]-my);sc/=pairs.length;
    const N=Array.from({length:8},()=>new Float64Array(8)),b=new Float64Array(8);
    const add=(r,t)=>{for(let i=0;i<8;i++){b[i]+=r[i]*t;for(let j=0;j<8;j++)N[i][j]+=r[i]*r[j];}};
    for(const p of pairs){const x=p[0]/170,y=p[1]/170,u=(p[2]-mx)/sc,v=(p[3]-my)/sc;add([x,y,1,0,0,0,-u*x,-u*y],u);add([0,0,0,x,y,1,-v*x,-v*y],v);}
    const h=solve(N.map(r=>[...r]),[...b]);if(!h)return null;
    const H=[...h,1],o=[];for(let j=0;j<3;j++){const g=j<2?1/170:1;o[j]=(H[j]*sc+mx*H[6+j])*g;o[3+j]=(H[3+j]*sc+my*H[6+j])*g;o[6+j]=H[6+j]*g;}
    return o.map(v=>v/o[8]);
  }

  function coarse(im,W,H,rnd){
    const f=Math.max(1,Math.max(W,H)/800),{d,w,h}=shrink(im,W,H,f);let best=null;
    for(const t of RG){
      const Rm=new Uint8Array(w*h),Gm=new Uint8Array(w*h);
      for(let p=0,i=0;p<w*h;p++,i+=4){if(isRed(d[i],d[i+1],d[i+2],t))Rm[p]=1;else if(isGrn(d[i],d[i+1],d[i+2],t))Gm[p]=1;}
      const a=dilate(Rm,w,h,2),g=dilate(Gm,w,h,2);for(let p=0;p<w*h;p++)a[p]&=g[p];
      let P=spots(a,w,h);if(P.length<12)continue;if(P.length>260)P=P.sort((x,y)=>y[2]-x[2]).slice(0,260);
      const at=(x,y)=>{x=Math.round(x);y=Math.round(y);if(x<1||y<1||x>=w-1||y>=h-1)return 0;let r=0,q=0;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){r+=Rm[(y+j)*w+x+i];q+=Gm[(y+j)*w+x+i];}return r>q&&r>1?1:q>r&&q>1?2:0;};
      for(let it=0;it<2600;it++){
        // Punkte aus der Umgebung eines Startpunkts bevorzugen
        const s=(rnd()*P.length)|0,ids=new Set([s]);const lim=w*(.12+rnd()*.9);let gd=0;
        while(ids.size<5&&gd++<40){const j=(rnd()*P.length)|0;if(Math.hypot(P[j][0]-P[s][0],P[j][1]-P[s][1])<lim)ids.add(j);}
        if(ids.size<5)continue;
        const E=ellipse([...ids].map(i=>P[i]));if(!E||E.r1<w*.05||E.r2>Math.max(w,h)*.75||E.r2/E.r1>3.2)continue;
        if(E.x<0||E.y<0||E.x>w||E.y>h)continue;
        const tol=Math.max(1.3,E.r1*.02);let n=0;const inl=[];
        for(const p of P){const x=p[0]-E.x,y=p[1]-E.y,q=Math.sqrt(E.A*x*x+2*E.B*x*y+E.C*y*y);if(Math.abs(q-1)*E.r1<tol){n++;inl.push(p);}}
        if(n<10||n>24)continue;
        // Farben entlang der Ellipse: 10-mal Rot, 10-mal Grün im Wechsel
        const m=unround(E);let c=0,ch=0,red=0,last=0;
        for(let k=0;k<160;k++){const u=Math.cos(k/160*2*Math.PI),v=Math.sin(k/160*2*Math.PI),o=at(E.x+m[0]*u+m[1]*v,E.y+m[1]*u+m[2]*v);if(o){c++;if(o===1)red++;if(last&&o!==last)ch++;last=o;}}
        const sc=n+c/160*14-Math.abs(ch-20)*.8-Math.abs(red/(c||1)-.5)*16+(E.r1/w)*6;
        if(c<85||ch<13||ch>27)continue;
        if(!best||sc>best.sc)best={sc,E,m,inl,at,f,w,h};
      }
      if(best&&best.sc>28)break;
    }
    return best;
  }

  function assign(B,rad,count){
    const {E,m,at,f}=B,d=m[0]*m[2]-m[1]*m[1];
    const pairs=[],list=[];
    for(const p of B.inl){const x=p[0]-E.x,y=p[1]-E.y,u=(m[2]*x-m[1]*y)/d,v=(-m[1]*x+m[0]*y)/d,deg=(Math.atan2(u,-v)*180/Math.PI+360)%360;
      const side=o=>{const a=(deg+o)*Math.PI/180,U=Math.sin(a),V=-Math.cos(a);return at(E.x+m[0]*U+m[1]*V,E.y+m[1]*U+m[2]*V);};
      const L=side(-6)||side(-4),Q=side(6)||side(4);if(!L||!Q||L===Q)continue;
      // Rot -> Grün im Uhrzeigersinn: Grenze nach einem geraden Segment
      list.push({deg,odd:L===1?0:1,p});}
    if(list.length<8)return null;
    // Der Reihe nach durchzählen; fehlt eine Grenze, verrät es der Farbwechsel. Dann beste Drehung wählen.
    list.sort((x,y)=>x.deg-y.deg);let c=0;list.forEach((o,i)=>{if(i)c+=o.odd!==list[i-1].odd?1:2;o.c=c;});
    const wrap=count&&c+(list[0].odd!==list[list.length-1].odd?1:2)===20, dist=(o,i)=>((o.deg-9-18*i)%360+540)%360-180;
    let bo=-1,be=1e9;if(wrap)for(let o=list[0].odd;o<20;o+=2){let e=0;for(const q of list)e+=Math.abs(dist(q,q.c+o));if(e<be){be=e;bo=o;}}
    for(const q of list){let i=(q.c+bo)%20;
      if(!wrap){let bd=99;for(let j=q.odd;j<20;j+=2){const e=Math.abs(dist(q,j));if(e<bd){bd=e;i=j;}}}
      pairs.push([...pol(rad,9+18*i),q.p[0]*f+f/2,q.p[1]*f+f/2]);}
    return pairs.length>=8?fitH(pairs):null;
  }

  /* Netz an den Farbkanten ausrichten; quad = 4 Kalibrierpunkte im Bild */
  function refine(im,W,H,quad,steps=[9,7,5,4,3,2.5,2.5]){
    const px=(x,y)=>{if(x<1||y<1||x>=W-2||y>=H-2)return null;const X=x|0,Y=y|0,a=x-X,b=y-Y,i=(Y*W+X)*4,o=[0,0,0];for(let k=0;k<3;k++)o[k]=(im[i+k]*(1-a)+im[i+4+k]*a)*(1-b)+(im[i+W*4+k]*(1-a)+im[i+W*4+4+k]*a)*b;return o;};
    let q=quad.map(p=>[...p]),good=0,rms=99,cnt=0,cols=null;
    const med=l=>{const o=[0,0,0];for(let k=0;k<3;k++){const v=l.map(c=>c[k]).sort((a,b)=>a-b);o[k]=v[v.length>>1];}return o;};
    for(let it=0;it<=steps.length;it++){
      let Hm=homography(ANCHORS,q);if(!Hm)return null;
      const S={B:[],C:[],R:[],G:[],K:[]},tag=[];
      for(let i=0;i<20;i++)for(const o of[-5,0,5]){const e=i%2===0,A=i*18+o;
        for(const[r,k]of[[60,e?'B':'C'],[82,e?'B':'C'],[125,e?'B':'C'],[145,e?'B':'C'],[103,e?'R':'G'],[166,e?'R':'G'],[179,'K']]){const c=px(...apply(Hm,...pol(r,A)));if(c){S[k].push(c);tag.push([k,c]);}}}
      if(Object.values(S).some(l=>l.length<12))return null;
      cols={};for(const k in S)cols[k]=med(S[k]);
      if(it===steps.length){ // Güte: passt jede Probe zur erwarteten Farbe?
        let ok=0,n=0;for(const[k,c]of tag){if(k==='K')continue;n++;let b='',bd=1e9;for(const j of'BCRG'){const m=cols[j],e=Math.hypot(c[0]-m[0],c[1]-m[1],c[2]-m[2]);if(e<bd){bd=e;b=j;}}if(b===k)ok++;}good=ok/n;break;}
      const w=steps[it],obs=[];
      const edge=(p,d,c1,c2)=>{ // Kante entlang d (Scheiben-mm) zwischen Farbe c1 und c2
        const D=[c2[0]-c1[0],c2[1]-c1[1],c2[2]-c1[2]],n2=D[0]**2+D[1]**2+D[2]**2;if(n2<700)return;
        const N=24,span=w+3,v=[];for(let j=0;j<=N;j++){const t=-span+2*span*j/N,c=px(...apply(Hm,p[0]+d[0]*t,p[1]+d[1]*t));if(!c)return;v.push(Math.max(-.5,Math.min(1.5,((c[0]-c1[0])*D[0]+(c[1]-c1[1])*D[1]+(c[2]-c1[2])*D[2])/n2)));}
        // Stelle mit dem besten Sprung; Draht in der Mitte stört nicht, weil er symmetrisch liegt
        const st=2*span/N,win=Math.max(2,Math.round(3/st)),gs=[];let bj=-1,bs=.45;for(let j=win;j<=N-win;j++){let a=0,b=0;for(let k=1;k<=win;k++){a+=v[j-k];b+=v[j+k];}const s=(b-a)/win;gs[j]=s;if(s>bs){bs=s;bj=j;}}
        if(bj<0)return;let o=0;const l=gs[bj-1],r=gs[bj+1];if(l!=null&&r!=null&&l+r-2*bs<-1e-6)o=.5*(l-r)/(l+r-2*bs);
        const t=-span+st*(bj+Math.max(-1,Math.min(1,o)));if(Math.abs(t)>w)return;
        const a=apply(Hm,p[0]-d[1],p[1]+d[0]),b=apply(Hm,p[0]+d[1],p[1]-d[0]),tl=Math.hypot(a[0]-b[0],a[1]-b[1])||1;
        obs.push({p,m:apply(Hm,p[0]+d[0]*t,p[1]+d[1]*t),n:[(a[1]-b[1])/tl,-(a[0]-b[0])/tl],s:bs});};
      for(let i=0;i<20;i++){const a=i*18+9,e=i%2===0,A=a*Math.PI/180,d=[Math.cos(A),Math.sin(A)];
        for(const r of[40,52,64,76,88,116,126,136,146,155])edge(pol(r,a),d,e?cols.B:cols.C,e?cols.C:cols.B);
        for(const r of[103,166])edge(pol(r,a),d,e?cols.R:cols.G,e?cols.G:cols.R);
        for(const o of[-6,-3,0,3,6]){const b=(i*18+o)*Math.PI/180,u=[Math.sin(b),-Math.cos(b)],bed=e?cols.B:cols.C,rg=e?cols.R:cols.G;
          edge(pol(99,i*18+o),u,bed,rg);edge(pol(107,i*18+o),u,rg,bed);edge(pol(162,i*18+o),u,bed,rg);edge(pol(170,i*18+o),u,rg,cols.K);}}
      if(obs.length<60)return null;
      // Gauß-Newton über die 8 Koordinaten der Kalibrierpunkte, Ausreißer gedämpft
      for(let rep=0;rep<2;rep++){
        const H0=homography(ANCHORS,q);if(!H0)return null;const HJ=[];for(let k=0;k<8;k++){const z=q.map(p=>[...p]);z[k>>1][k&1]+=.5;HJ.push(homography(ANCHORS,z));}
        const res=obs.map(o=>{const c=apply(H0,...o.p);return(c[0]-o.m[0])*o.n[0]+(c[1]-o.m[1])*o.n[1];}),ab=res.map(Math.abs).sort((a,b)=>a-b),sg=Math.max(.35,1.5*ab[ab.length>>1]);
        const N=Array.from({length:8},()=>new Array(8).fill(0)),b=new Array(8).fill(0);
        obs.forEach((o,i)=>{const c=apply(H0,...o.p),wt=o.s/(1+(res[i]/sg)**2)**2,J=HJ.map(h=>{const z=apply(h,...o.p);return((z[0]-c[0])*o.n[0]+(z[1]-c[1])*o.n[1])/.5;});for(let x=0;x<8;x++){b[x]-=wt*J[x]*res[i];for(let y=0;y<8;y++)N[x][y]+=wt*J[x]*J[y];}});
        for(let x=0;x<8;x++)N[x][x]+=1e-3;const dx=solve(N,b);if(!dx||dx.some(v=>!isFinite(v)))return null;
        q=q.map((p,i)=>[p[0]+dx[2*i],p[1]+dx[2*i+1]]);rms=sg/1.5;cnt=obs.length;
      }
    }
    return{quad:q,good,rms,cnt};
  }

  function findBoard(im,W,H,seed=1){
    let z=seed*7919+13;const rnd=()=>{z=(z*1103515245+12345)%2147483648;return z/2147483648;};
    const B=coarse(im,W,H,rnd);if(!B)return null;
    // Doppel- oder Tripelring erwischt? Beides durchrechnen, das passendere Netz gewinnt.
    let r=null;
    for(const rad of[166,103])for(const count of[0,1]){if(r&&r.good>.93&&r.cnt>400)break;const H0=assign(B,rad,count),c=H0&&refine(im,W,H,ANCHORS.map(a=>apply(H0,...a)));if(c&&(!r||c.good>r.good))r=c;}
    return r&&r.good>.8&&r.cnt>200?r:null;
  }

  /* Lage der Kamera zur Scheibe aus der Homographie */
  function pose(H, vw, vh) {
    // Blickrichtung aus der Homographie; Brennweite der iPhone-Hauptkamera geschätzt
    const f = .82*Math.max(vw, vh), cx = vw/2, cy = vh/2;
    const col = i => { const a=H[i], b=H[i+3], c=H[i+6]; return [(a-cx*c)/f, (b-cy*c)/f, c]; };
    let r1=col(0), r2=col(1), t=col(2);
    const L = 2/(Math.hypot(...r1)+Math.hypot(...r2));
    r1=r1.map(v=>v*L); r2=r2.map(v=>v*L); t=t.map(v=>v*L);
    let n=[r1[1]*r2[2]-r1[2]*r2[1], r1[2]*r2[0]-r1[0]*r2[2], r1[0]*r2[1]-r1[1]*r2[0]];
    const nl=Math.hypot(...n)||1; n=n.map(v=>v/nl);
    if (n[0]*t[0]+n[1]*t[1]+n[2]*t[2] > 0) n=n.map(v=>-v);   // zeigt zur Kamera
    const out = (X, Y, Z) => {
      const p=[0,1,2].map(i=>r1[i]*X+r2[i]*Y+t[i]+n[i]*Z);
      return [p[0]/p[2]*f+cx, p[1]/p[2]*f+cy];
    };
    const tl=Math.hypot(...t), tilt=Math.acos(Math.min(1,Math.abs(n[0]*t[0]+n[1]*t[1]+n[2]*t[2])/tl))*180/Math.PI;
    return {out, tilt};
  }

  /* Kamerageometrie: quad = 4 Punkte im Videobild. Liefert Ausschnitt und Abbildungen */
  function setup(quad, vw, vh, maxSide = 960) {
    const H = homography(ANCHORS, quad);
    if (!H) return null;
    let x0=1e9, y0=1e9, x1=-1e9, y1=-1e9;
    for (let a = 0; a < 360; a += 6) {
      const [u, v] = apply(H, ...pol(R.d2*1.5, a));
      x0=Math.min(x0,u); x1=Math.max(x1,u); y0=Math.min(y0,v); y1=Math.max(y1,v);
    }
    // Kamerageometrie; Brennweite der iPhone-Hauptkamera geschätzt
    const P3 = pose(H, vw, vh);
    for (let a = 0; a < 360; a += 10) {                      // Platz für die Flights vor der Scheibe
      const [u, v] = P3.out(...pol(R.d2, a), 165);
      x0=Math.min(x0,u-10); x1=Math.max(x1,u+10); y0=Math.min(y0,v-10); y1=Math.max(y1,v+10);
    }
    x0=Math.max(0,Math.floor(x0)); y0=Math.max(0,Math.floor(y0));
    x1=Math.min(vw,Math.ceil(x1)); y1=Math.min(vh,Math.ceil(y1));
    const cw = x1-x0, ch = y1-y0;
    if (cw < 80 || ch < 80) return null;
    const s = Math.min(1, maxSide/Math.max(cw, ch)), W = Math.round(cw*s), Hh = Math.round(ch*s);
    const q2 = quad.map(([u,v]) => [(u-x0)*s, (v-y0)*s]);
    const B2I = homography(ANCHORS, q2), I2B = homography(q2, ANCHORS);
    if (!B2I || !I2B) return null;
    const out = (X, Y, Z) => { const [u,v]=P3.out(X,Y,Z); return [(u-x0)*s, (v-y0)*s]; }, tilt = P3.tilt;
    const [ax,ay]=apply(B2I,-100,0),[bx,by]=apply(B2I,100,0),[qx,qy]=apply(B2I,0,-100),[wx,wy]=apply(B2I,0,100);
    const ppmm = Math.sqrt(Math.hypot(ax-bx,ay-by)*Math.hypot(qx-wx,qy-wy))/200;
    return {x0,y0,cw,ch,W,H:Hh,s,B2I,I2B,out,tilt,ppmm};
  }

  /* Helligkeitsabgleich zwischen zwei Bildern (Automatik der Kamera) */
  function gains(ref, cur) {
    const h=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)], g=[1,1,1], c=[0,0,0];
    for (let i=0;i<ref.length;i+=4*37) for (let k=0;k<3;k++) {
      const a=ref[i+k], b=cur[i+k];
      if (a>40&&a<235&&b>25&&b<245) { h[k][Math.min(255,Math.round(b/a*100))]++; c[k]++; }
    }
    for (let k=0;k<3;k++) if (c[k]>60) { let s=0,j=0; while((s+=h[k][j])<c[k]/2) j++; g[k]=j/100; }
    return g;
  }

  const THR = 58, LOW = 34;
  /* 0..765 Unterschied; toleriert 1 px Wackeln */
  function pixDiff(ref, cur, i, W, g) {
    const r=cur[i], gg=cur[i+1], b=cur[i+2];
    const best = Math.abs(r-ref[i]*g[0])+Math.abs(gg-ref[i+1]*g[1])+Math.abs(b-ref[i+2]*g[2]);
    if (best < LOW) return best;
    // Liegt der Wert zwischen den Nachbarn des Vergleichsbilds, ist es nur eine verwackelte Kante
    let sum=0;
    for (let k=0;k<3;k++) {
      let lo=255*3, hi=0; const c=cur[i+k];
      for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
        const v=ref[i+4*(dy*W+dx)+k]; if(v<lo)lo=v; if(v>hi)hi=v;
      }
      lo*=g[k]; hi*=g[k]; sum += c<lo?lo-c:c>hi?c-hi:0;
    }
    return Math.min(best,sum);
  }
  function isShadow(ref, cur, i, g) {
    const a=ref[i]*g[0], b=ref[i+1]*g[1], c=ref[i+2]*g[2], n=a*a+b*b+c*c;
    if (n < 900) return false;
    const k=(cur[i]*a+cur[i+1]*b+cur[i+2]*c)/n;
    if (k<.35||k>.98) return false;
    return Math.abs(cur[i]-k*a)+Math.abs(cur[i+1]-k*b)+Math.abs(cur[i+2]-k*c) < 10+.05*(a+b+c)*k;
  }

  /* Zusammenhängende Flächen im Unterschiedsbild */
  function blobs(ref, cur, G) {
    const {W,H}=G, g=gains(ref,cur), D=new Uint16Array(W*H), M=new Uint8Array(W*H);
    let area=0;
    for (let y=1;y<H-1;y++) for (let x=1,p=y*W+1;x<W-1;x++,p++) {
      const i=p*4, d=pixDiff(ref,cur,i,W,g); D[p]=d;
      if (d>THR && !isShadow(ref,cur,i,g)) { M[p]=1; area++; }
    }
    // Lücken bis 2 px beim Verbinden überbrücken
    const seen=new Uint8Array(W*H), list=[], st=new Int32Array(W*H);
    for (let p0=0;p0<W*H;p0++) if (M[p0]&&!seen[p0]) {
      let top=0; st[top++]=p0; seen[p0]=1; const px=[]; let sum=0, edge=0;
      while (top) {
        const p=st[--top], x=p%W, y=(p/W)|0; px.push(p); sum+=D[p];
        if (x<3||y<3||x>W-4||y>H-4) edge++;
        for (let dy=-3;dy<=3;dy++) { const yy=y+dy; if(yy<0||yy>=H) continue;
          for (let dx=-3;dx<=3;dx++) { const xx=x+dx; if(xx<0||xx>=W) continue;
            const q=yy*W+xx; if (M[q]&&!seen[q]) { seen[q]=1; st[top++]=q; } } }
      }
      if (px.length>=12) list.push({px,sum,edge,n:px.length});
    }
    list.sort((a,b)=>b.sum-a.sum);
    return {list,area,D,g,frac:area/(W*H)};
  }

  function pca(px, W) {
    let mx=0,my=0; for (const p of px){mx+=p%W;my+=(p/W)|0;} mx/=px.length; my/=px.length;
    let a=0,b=0,c=0; for (const p of px){const x=p%W-mx,y=((p/W)|0)-my;a+=x*x;b+=x*y;c+=y*y;}
    const th=.5*Math.atan2(2*b,a-c); return {mx,my,ux:Math.cos(th),uy:Math.sin(th)};
  }

  /* Spitze eines Pfeils aus seiner Fläche bestimmen */
  function tipOf(blob, all, D, G) {
    const {W,H,ppmm}=G; let px=blob.px;
    let {mx,my,ux,uy}=pca(px,W);
    // Richtung Scheibe -> Flight nach Kamerageometrie
    const [bx,by]=apply(G.I2B,mx,my), p0=G.out(bx,by,0), p1=G.out(bx,by,120);
    let vx=p1[0]-p0[0], vy=p1[1]-p0[1]; const vl=Math.hypot(vx,vy)||1; vx/=vl; vy/=vl;
    const span=q=>{let lo=1e9,hi=-1e9;for(const p of q){const t=(p%W-mx)*ux+(((p/W)|0)-my)*uy;if(t<lo)lo=t;if(t>hi)hi=t;}return[lo,hi];};
    // Bruchstücke (Spitze, Barrel, Schaft) einsammeln: in Pfeilrichtung oder direkt anliegend
    const cone=Math.min(1,vl/(45*ppmm)), reach=vl/120*150+25*ppmm, parts=[blob];
    const ctr=o=>o.c||(o.c=pca(o.px,W));
    for (const o of all) if (o!==blob && !o.used && o.n>=Math.max(14,3*ppmm*ppmm)) {
      const c=ctr(o), dx=c.mx-mx, dy=c.my-my, d=Math.hypot(dx,dy), cs=Math.abs(dx*vx+dy*vy)/(d||1);
      if (d<reach && (d<30*ppmm || cone>.5&&cs>.8)) parts.push(o);
    }
    if(parts.length>1){
      // Gerade mit den meisten Bildpunkten: durch zwei Teil-Schwerpunkte, Ausreißer raus
      let best=null; for(let i=0;i<parts.length&&i<9;i++)for(let j=0;j<i;j++){
        const a=ctr(parts[i]),b=ctr(parts[j]),dx=b.mx-a.mx,dy=b.my-a.my,l=Math.hypot(dx,dy);if(l<8*ppmm)continue;
        const ex=dx/l,ey=dy/l; let sc=0;const inn=[];
        for(const o of parts){const c=ctr(o),off=Math.abs((c.mx-a.mx)*ey-(c.my-a.my)*ex);if(off<7*ppmm){sc+=Math.sqrt(o.n)*(1-off/(9*ppmm));inn.push(o);}}
        sc*=.6+.4*Math.abs(ex*vx+ey*vy)*cone;
        if(inn.includes(blob)&&(!best||sc>best.sc))best={sc,inn,ex,ey};
      }
      if(best){px=[];for(const o of best.inn){o.used=true;for(const p of o.px)px.push(p);}}
      for(const o of parts)if(ctr(o)&&Math.hypot(o.c.mx-mx,o.c.my-my)<30*ppmm)o.used=true;
    }
    let lo,hi;
    ({mx,my,ux,uy}=pca(px,W)); [lo,hi]=span(px);
    const len=hi-lo; if (len<9*ppmm) return null;
    // Breitenprofil: Flight ist breit, Spitze schmal
    const N=24, w=new Float64Array(N);
    for (const p of px){const t=((p%W-mx)*ux+(((p/W)|0)-my)*uy-lo)/len;w[Math.min(N-1,Math.max(0,(t*N)|0))]++;}
    let head=0,tail=0; for(let i=0;i<9;i++){head+=w[i];tail+=w[N-1-i];}
    const wide=(tail-head)/(tail+head+1);                    // >0: Flight liegt bei hi
    const geo=(ux*vx+uy*vy)*Math.min(1,vl/(45*ppmm));        // >0: Flight liegt bei hi
    const dir=geo*1.2+wide;
    if (dir<0){ux=-ux;uy=-uy;[lo,hi]=[-hi,-lo];}
    // Achse aus der schmalen, spitzennahen Hälfte nachziehen
    let sx=mx, sy=my;
    const fit=(from,to,band)=>{
      const nb=Math.max(4,Math.round((to-from)/3)), S=Array.from({length:nb},()=>[]);
      for(const p of px){const x=p%W-sx,y=((p/W)|0)-sy,t=x*ux+y*uy,o=-x*uy+y*ux;
        if(t<from||t>=to||Math.abs(o)>band)continue;S[Math.min(nb-1,((t-from)/(to-from)*nb)|0)].push(o);}
      let n=0,a=0,b=0,c=0,d=0;
      S.forEach((q,i)=>{if(q.length<2)return;q.sort((x,y)=>x-y);const o=(q[(q.length*.1)|0]+q[(q.length*.9)|0])/2,t=from+(i+.5)*(to-from)/nb;n++;a+=t;b+=o;c+=t*t;d+=t*o;});
      const det=n*c-a*a; if(n<4||Math.abs(det)<1e-6)return;
      const m=(n*d-a*b)/det,q=(b-m*a)/n;
      if(Math.abs(m)>.45)return;
      sx+=-uy*q; sy+=ux*q; const nx=ux-uy*m,ny=uy+ux*m,l=Math.hypot(nx,ny); ux=nx/l;uy=ny/l;
    };
    fit(lo,lo+len*.62,14*ppmm); fit(lo,lo+len*.6,7*ppmm); fit(lo,lo+len*.55,5*ppmm);
    // unteres Ende auf der Achse
    const ts=[]; const near=2.6*ppmm+1.2;
    for(const p of px){const x=p%W-sx,y=((p/W)|0)-sy;if(Math.abs(-x*uy+y*ux)<=near)ts.push(x*ux+y*uy);}
    if(ts.length<8)return null; ts.sort((a,b)=>a-b);
    let t=ts[Math.min(3,ts.length-1)];
    // schwache Spitze weiterverfolgen
    const val=q=>{let best=0;for(let o=-1;o<=1;o++){const x=Math.round(sx+ux*q-uy*o),y=Math.round(sy+uy*q+ux*o);
      if(x>0&&y>0&&x<W-1&&y<H-1){const d=D[y*W+x];if(d>best)best=d;}}return best;};
    for(let q=t-1,gap=0;q>t-1&&gap<4||gap<4;q--){ if(q<lo-30*ppmm)break; if(val(q)>LOW){t=q;gap=0;}else gap++; }
    const tx=sx+ux*(t+.5), ty=sy+uy*(t+.5), [X,Y]=apply(G.I2B,tx,ty);
    const sure=Math.min(1,Math.abs(dir)/.5)*Math.min(1,len/(35*ppmm));
    return {x:X,y:Y,ix:tx,iy:ty,ux,uy,len,sure};
  }

  /* Ablaufsteuerung: Bilder rein, Ereignisse raus */
  class Tracker {
    constructor(G){this.G=G;this.ref=null;this.empty=null;this.prev=null;this.darts=[];this.mode='init';this.still=0;this.moved=0;this.last=0;this.dirty=true;this.blockT=0;this.state='';}
    reset(){this.ref=this.empty=null;this.darts=[];this.mode='init';this.still=0;this.dirty=true;}
    motion(cur){
      const p=this.prev,W=this.G.W,H=this.G.H; if(!p)return 1; let n=0,c=0,S=0;
      const v=[]; for(let y=2;y<H;y+=6)for(let x=2;x<W;x+=6){const i=(y*W+x)*4;const d=cur[i]+2*cur[i+1]+cur[i+2]-p[i]-2*p[i+1]-p[i+2];v.push(d);S+=d;c++;}
      S/=c; for(const d of v)if(Math.abs(d-S)>72)n++; return n/c;
    }
    push(cur,now){
      const ev=[], m=this.motion(cur); this.prev=cur;
      if(m>.0025){this.still=now;this.dirty=true;return this.out('bewegung',ev);}
      if(!this.still)this.still=now;
      if(now-this.still<420)return this.out(this.state||'bewegung',ev);
      if(!this.dirty&&now-this.last<1500)return this.out(this.state,ev);
      this.last=now;this.dirty=false;
      if(this.mode==='init'){this.ref=this.empty=cur;this.mode='wurf';return this.out('bereit',ev);}
      const G=this.G, minPx=Math.max(24,22*G.ppmm*G.ppmm), big=r=>r.list.filter(b=>b.n>=minPx);
      if(this.darts.length){
        const e=blobs(this.empty,cur,G), eb=big(e);
        if(!eb.length){this.darts=[];this.ref=this.empty=cur;this.mode='wurf';ev.push({type:'clear'});return this.out('bereit',ev);}
      }
      if(this.mode==='ziehen')return this.out('ziehen',ev);
      const r=blobs(this.ref,cur,G), rb=big(r);
      if(!rb.length){this.blockT=0;this.ref=cur;if(!this.darts.length)this.empty=cur;return this.out('bereit',ev);}
      const maxPx=6500*G.ppmm*G.ppmm;
      if(rb[0].n>maxPx||r.area>maxPx*2.2){ if(!this.blockT)this.blockT=now; this.dirty=true;
        return this.out(now-this.blockT>9000?'verschoben':'verdeckt',ev); }
      this.blockT=0;
      // Pfeil weg statt dazu?
      if(this.darts.length){
        const g=gains(this.empty,cur),b=rb[0];let back=0;
        for(const p of b.px)if(p>G.W&&p<G.W*(G.H-1)&&pixDiff(this.empty,cur,p*4,G.W,g)<=THR)back++;
        if(back/b.n>.6){this.mode='ziehen';return this.out('ziehen',ev);}
      }
      if(this.darts.length>=3){this.ref=cur;return this.out('voll',ev);}
      for(const b of rb){
        if(b.used||this.darts.length>=3)continue; b.used=true;
        if(ev.length&&b.sum<rb[0].sum*.5)continue;
        const t=tipOf(b,r.list,r.D,G); if(!t||ev.length&&t.len<45*G.ppmm)continue;
        const s=score(t.x,t.y); if(Math.hypot(t.x,t.y)>R.d2*1.45)continue;
        const d={...t,...s,unsure:s.edge<2||t.sure<.6}; this.darts.push(d); ev.push({type:'dart',dart:d});
      }
      if(ev.length)this.ref=cur;
      return this.out(this.darts.length>=3?'voll':'bereit',ev);
    }
    out(state,events){this.state=state;return{state,events};}
  }
  return {ORDER,R,ANCHORS,findBoard,refine,coarse,assign,homography,apply,score,setup,blobs,tipOf,Tracker,pol};
})();
if (typeof module !== 'undefined') module.exports = Vision;
