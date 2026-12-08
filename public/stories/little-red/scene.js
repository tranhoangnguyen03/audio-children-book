export function createScene(canvas, options = {}) {
  const c = canvas.getContext('2d');
  const paper = '#f7e9c8', ink = '#483f32', red = '#b64233';
  const motionPreference = options.still ? {matches: true} : matchMedia('(prefers-reduced-motion: reduce)');
  let page = 0, beat = 0, enteredAt = 0, actionAt = 0;
function shape(path,fill,shadow=false){const p=new Path2D(path);c.save();if(shadow){c.shadowColor='#30382f50';c.shadowOffsetX=3;c.shadowOffsetY=5;c.shadowBlur=4}c.fillStyle=fill;c.fill(p);c.shadowColor='transparent';c.strokeStyle='#4c422f55';c.lineWidth=1;c.stroke(p);c.restore()}
function group(x,y,s,fn){c.save();c.translate(x,y);c.scale(s,s);fn();c.restore()}
function oval(x,y,rx,ry,color){c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill()}
function pine(x,y,s,tone,fold=1){group(x,y,s,()=>{c.scale(fold,1);shape('M-4 0V-88H4V0Z','#775f45',true);shape('M0 -149L-23 -107L-15 -108L-36 -76L-25 -78L-48 -40L-36 -42L-53 -16L0 -23L49 -15L33 -43L43 -40L24 -77L32 -73L13 -110L21 -104Z',tone,true);shape('M0 -146L0 -24L48 -16L32 -43L42 -41L23 -78L32 -74L12 -110L20 -105Z','#213e363d');for(let j=0;j<4;j++)shape('M-3 '+(-108+j*23)+'l-12 13 13 -8Z','#e4dda674')})}
function child(x,y,s){group(x,y,s,()=>{shape('M-11 0l2 -17h6v17Zm17 0l-2 -17h6l3 17Z',ink);shape('M-7 -57Q-24 -42 -25 -16Q-8 -9 16 -15L4 -55Z',red,true);shape('M-8 -54l-10 34 8 -2Z','#d15b45');shape('M-15 -48Q-21 -66 -7 -77Q5 -86 13 -69L18 -56L10 -51Z',red,true);shape('M1 -69Q11 -71 12 -61L17 -58L11 -56Q9 -47 0 -52L-5 -57Z','#e3b787');oval(9,-62,1.4,1.4,ink);shape('M12 -23q4 -24 16 -3l-3 1q-7 -16 -10 2Z','#9a693b');shape('M8 -26l23 -1 -4 13 -14 -1Z','#bc8647',true)})}
function wolf(x,y,s){group(x,y,s,()=>{shape('M-9 -12Q-34 -8 -43 -35Q-25 -31 -14 -25Z','#718688',true);shape('M-15 -2Q-24 -29 -3 -48L10 -42Q21 -21 16 -1Z','#718688',true);shape('M-12 -43L-19 -69L-5 -61L4 -76L11 -58L28 -48L14 -38L0 -36Z','#899c99',true);shape('M1 -47L27 -49L13 -39L4 -38Z','#eee3c9');oval(26,-49,3,2.5,ink);oval(9,-55,2,2,ink);shape('M-8 -42L4 -38L-1 -20L-12 -29Z','#ddd4b8')})}
function cottage(){shape('M91 211V117L192 67L295 116V215Z','#dca973',true);shape('M74 121L187 49L308 118L299 127L188 70L84 131Z','#994936',true);shape('M175 208V146Q187 126 201 146V208Z','#825c46');for(const x of [117,237]){group(x,147,1,()=>{shape('M0 0h25v29H0Z','#f8df9b',true);shape('M11 0h3v29h-3ZM0 13h25v3H0Z','#916c4c')})}}
function grandma(){group(205,254,.85,()=>{shape('M-19 0q0 -55 22 -55 17 3 21 55Z','#786687',true);oval(1,-61,14,17,'#d7ac89');oval(-10,-78,9,9,'#d5d0bd');shape('M-14 -63q-5 -28 19 -21 10 4 12 15l-9 -4 -7 4 -4 -5Z','#e6deca');oval(-3,-64,2,2,ink);oval(8,-65,2,2,ink)})}
const grain=document.createElement('canvas');grain.width=grain.height=96;const gc=grain.getContext('2d');let seed=321;function rand(){seed=seed*16807%2147483647;return seed/2147483647}for(let i=0;i<2000;i++){gc.fillStyle=i%2?'#3d341314':'#fff9e52b';gc.fillRect(rand()*96,rand()*96,rand()*2+.4,1)}

const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => 1 - Math.pow(1 - clamp(value), 3);
function hinge(x, y, delay, drawPiece, elapsed) {
  const fraction = motionPreference.matches ? 1 : clamp((elapsed - delay) / 850);
  const angle = fraction === 1 ? 0 : (1 - ease(fraction)) * 1.49 - Math.sin(fraction * Math.PI * 3) * .065 * (1 - fraction);
  c.save();
  c.translate(x, y);
  c.transform(1, 0, Math.sin(angle) * .16, Math.cos(angle), 0, 0);
  drawPiece();
  c.restore();
}
function flower(x, y, time, color) {
  group(x, y, 1, () => {
    c.rotate(motionPreference.matches ? 0 : Math.sin(time / 1100 + x) * .035);
    shape('M-1 0L-1 -19H1V0Z', '#617b4b');
    shape('M0 -8Q-14 -17 -11 -6L0 -3Z', '#7d965d', true);
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * .4;
      oval(Math.cos(a) * 5, -23 + Math.sin(a) * 5, 4, 4, color);
    }
    oval(0, -23, 2.4, 2.4, '#be8c45');
  });
}
function huntsman(x, y, scale) {
  group(x, y, scale, () => {
    shape('M-14 0v-29h10v29ZM7 0v-29h10v29Z', '#604b39');
    shape('M-24 -29L-18 -67L10 -68L23 -29Z', '#647359', true);
    shape('M-12 -28L-9 -65L0 -65L4 -28Z', '#89956e');
    shape('M-8 -69v-19h17v21Z', '#d6ac80', true);
    shape('M-21 -89h49v5h-49ZM-13 -90l5 -19h21l5 19Z', '#665846', true);
    oval(6, -79, 1.5, 1.5, ink);
    shape('M16 -56l15 17 -5 6 -16 -15Z', '#647359', true);
  });
}

// All facial details share the same head coordinates and face Red, on the left.
function bedWolf(time, pawsOnly = false, sleeping = false) {
  const reveal = motionPreference.matches ? 1 : ease((time - actionAt) / 600);
  const eyes = beat >= 1 && !sleeping ? (beat === 1 ? reveal : 1) : 0;
  const hands = beat >= 2 && !sleeping ? (beat === 2 ? reveal : 1) : 0;
  const jaw = beat === 3 && !sleeping ? reveal : 0;
  group(34, -72, 1.18, () => {
    if (pawsOnly) {
      if (!hands) return;
      // Shoulder, forearm and rounded fingers form one attached paper piece.
      group(1, 1, 1, () => {
        c.rotate(-.22 * hands);
        shape('M11 -8Q-5 -14 -18 -1L-37 4Q-46 -5 -50 0L-47 7Q-60 2 -61 8L-51 13Q-64 12 -62 18L-50 20Q-58 24 -52 28Q-37 28 -28 18L-5 14L16 8Z', '#829792', true);
        shape('M-42 12l-8 -3M-42 18l-9 -2', '#657d78');
      });
      return;
    }
    shape('M-9 -15Q-23 -3 -24 39L31 43Q35 4 20 -17Z', '#718985', true);
    shape('M-6 -13L13 -9L17 20L-12 19Z', '#ded8c2');
    // Nightcap behind the ears, with a band across the crown.
    shape('M-15 -50Q-6 -78 22 -66Q38 -57 36 -40L24 -35Z', '#f3e9d3', true);
    oval(36, -39, 5, 5, paper);
    shape('M-22 -34L-24 -69L-7 -51L12 -68L22 -39L27 -21L16 -5L-8 -8L-26 -23Z', '#8b9e98', true);
    shape('M-20 -59L-18 -39L-9 -46Z', '#b6b5a5');
    shape('M11 -58L4 -45L17 -40Z', '#b6b5a5');
    shape('M-8 -51Q6 -57 23 -47L25 -41Q9 -49 -7 -44Z', paper, true);
    if (sleeping) {
      shape('M-17 -31Q-10 -26 -4 -32L-4 -30Q-10 -23 -17 -29Z', ink);
    } else {
      oval(-11, -33, 4 + eyes * 3, 5 + eyes * 3, paper);
      oval(-13, -32, 2.2 + eyes, 3 + eyes, ink);
      oval(-14, -34, .9, 1.2, paper);
    }
    // Dark mouth remains inside the muzzle; the lower jaw opens at its hinge.
    shape(`M-32 -20L14 -22L20 -12L-11 ${-8 + jaw * 15}L-34 ${-13 + jaw * 10}Z`, ink);
    shape(`M-34 ${-13 + jaw * 10}L-9 ${-8 + jaw * 15}L20 -12L15 -4L-11 ${-3 + jaw * 15}L-32 ${-8 + jaw * 10}Z`, '#c9ceba', true);
    shape('M-20 -29L-43 -24L-40 -17L-12 -14L14 -22L0 -24Z', '#e7dec4', true);
    oval(-42, -23, 5, 3.5, ink);
    if (jaw > .15) {
      shape('M-34 -17L-30 -10L-26 -16ZM-21 -15L-17 -8L-13 -15ZM-7 -17L-3 -10L1 -19Z', paper);
    }
  });
}

function room(time, elapsed) {
  c.fillStyle = '#d9c5a6'; c.fillRect(0, 0, 400, 340);
  for (let i = 0; i < 15; i++) shape('M' + (i*29) + ' 0v250h2V0Z', '#c6b590');
  shape('M0 245H400V340H0Z', '#b59876');
  for (let i = 0; i < 6; i++) shape('M0 ' + (260+i*16) + 'H400v1H0Z', '#a78a68');
  hinge(55, 180, 0, () => {
    shape('M-32 -120h75v100h-75Z', '#8c7254', true);
    shape('M-26 -114h63v88h-63Z', '#b3c6b8');
    pine(3, -25, .5, '#758f78');
    shape('M4 -114h5v88H4ZM-26 -73h63v5h-63Z', paper);
  }, elapsed);
  hinge(272, 287, 100, () => {
    shape('M-73 8v-103h9V8ZM71 8v-133h9V8Z', '#815744', true);
    shape('M-69 -90h142v84H-69Z', '#b38361', true);
    shape('M-63 -84h128v59H-63Z', '#ebdfc0', true);
    oval(44, -86, 23, 14, paper);
    if (page === 4) {
      bedWolf(time);
    } else if (beat === 0) {
      bedWolf(time, false, true);
    }
    shape('M-62 -60Q4 -69 22 -53L64 -42V-18H-62Z', '#9b5550', true);
    for (let i = 0; i < 6; i++) shape('M' + (-54+i*21) + ' -57v36h3v-36Z', '#c38370');
    if (page === 4) bedWolf(time, true);
  }, elapsed);
  if (page === 4) {
    hinge(118, 290, 260, () => child(0, 0, 1.4), elapsed);
  } else {
    hinge(82, 293, 220, () => huntsman(0, 0, 1.15), elapsed);
    if (beat === 1) {
      hinge(166, 303, 0, () => child(0, 0, 1.1), time - actionAt);
      hinge(229, 302, 140, () => group(-205*.95, -254*.95, .95, grandma), time - actionAt);
    }
    const opened = beat ? ease((time-actionAt)/850) : 0;
    group(400, 40, 1, () => {
      c.scale(Math.max(.05, 1-opened*.95), 1);
      shape('M-55 0H0V284L-12 276 -25 285 -40 278 -55 284Z', '#738a76', true);
      shape('M-40 0h7v277h-7ZM-20 0h6v278h-6Z', '#a7b49a');
    });
  }
}
function landscape(time, elapsed) {
  c.fillStyle = '#d5dbc4'; c.fillRect(0,0,400,340);
  oval(279,59,26,26,'#f5dba0');
  shape('M0 146Q78 57 164 117T315 100Q360 72 400 105V221H0Z','#a5b6a0');
  for(let j=0;j<12;j++) {
    const x = j*41-17, y = 175+12*Math.sin(j);
    hinge(x,y,40+j*25,()=>pine(0,0,.44+.14*Math.sin(j*2),'#789586'),elapsed);
  }
  shape('M0 183Q103 151 217 180T400 161V340H0Z','#aec097');
  shape('M0 242Q116 192 221 213T400 190V340H0Z','#829e78',true);
  shape('M129 340Q239 273 189 245T212 191Q175 212 209 230T222 273L300 340Z','#dfc99e',true);
  if ([0,3,6].includes(page)) hinge(195,215,120,()=>group(-195,-215,1,cottage),elapsed);
  hinge(0,235,280,()=>pine(0,0,1.3,'#456e60'),elapsed);
  hinge(387,236,340,()=>pine(0,0,1.25,'#517563'),elapsed);
  if (page === 1) {
    hinge(291,253,220,()=>wolf(0,0,1.15),elapsed);
    const opened = beat ? ease((time-actionAt)/800) : 0;
    hinge(291+45*opened,266,400,()=>pine(0,0,1.2,'#3e695a',Math.cos(opened*1.26)),elapsed);
    hinge(112,287,140,()=>child(0,0,1.3),elapsed);
  } else if (page === 2) {
    const walk = motionPreference.matches ? 1 : ease(elapsed/2300);
    hinge(255+125*walk,218-25*walk,100,()=>wolf(0,0,.85),elapsed);
    hinge(143,291,240,()=>{ c.rotate(-.15); child(0,0,1.23); },elapsed);
    for(let j=0;j<10;j++) flower(193+j*17,269+(j%3)*21,time,['#dab7a2','#f0d99a','#c5b1c6'][j%3]);
  } else if (page === 3) {
    hinge(227,255,220,()=>wolf(0,0,1.3),elapsed);
    if (beat) {
      const opened = ease((time-actionAt)/800);
      group(175,208,1,()=>{
        shape('M0 0V-62Q12 -82 26 -62V0Z','#3e4238');
        c.scale(Math.cos(opened*1.35),1);
        shape('M0 0V-62Q12 -82 26 -62V0Z','#a27550',true);
        oval(21,-28,2,2,'#e2c891');
      });
    }
  } else {
    const walk = motionPreference.matches ? 1 : ease(elapsed/1700);
    hinge(139+30*walk,290,220,()=>child(0,0,1.3),elapsed);
    if (page === 6) hinge(255,282,330,()=>group(-205,-254,1,grandma),elapsed);
  }
  for(let j=0;j<17;j++) flower((j*73+18)%400,322+(j%3)*9,time,j%2?'#efc880':'#d4b796');
}
function render(state) {
  ({page, beat, enteredAt, actionAt} = state);
  const time = state.time;
  c.setTransform(2.5,0,0,2.5,0,0);
  const elapsed = time-enteredAt;
  if (page === 4 || page === 5) room(time,elapsed);
  else landscape(time,elapsed);
  c.fillStyle = c.createPattern(grain,'repeat');
  c.fillRect(0,0,400,340);
}


  return {render};
}
