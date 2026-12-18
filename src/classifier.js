let weights = null;
export const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export async function loadClassifier() {
  if (weights) return weights;
  const response = await fetch('/models/asl-weights.json');
  if (!response.ok) throw new Error('The sign model could not be loaded. Please try again.');
  weights = await response.json();
  return weights;
}

export function normalize(landmarks, width = 640, height = 480) {
  const base = landmarks[0];
  const points = landmarks.flatMap((point) => [
    (Math.min(Math.round(point.x * width), width - 1) - Math.min(Math.round(base.x * width), width - 1)),
    (Math.min(Math.round(point.y * height), height - 1) - Math.min(Math.round(base.y * height), height - 1)),
  ]);
  const max = Math.max(...points.map(Math.abs));
  return max > 0 ? points.map((value) => value / max) : null;
}

function dense(input, layer, activation) {
  const output = layer.bias.slice();
  for (let i = 0; i < input.length; i++) {
    const row = layer.kernel[i];
    for (let j = 0; j < output.length; j++) output[j] += input[i] * row[j];
  }
  if (activation === 'mish') return output.map((x) => x * Math.tanh(Math.max(x, 0) + Math.log1p(Math.exp(-Math.abs(x)))));
  if (activation === 'softmax') {
    const max = Math.max(...output);
    const exp = output.map((x) => Math.exp(x - max));
    const sum = exp.reduce((a, b) => a + b, 0);
    return exp.map((x) => x / sum);
  }
  return output;
}

export function classify(landmarks, width, height, category = 'alphabet', motion = [], context = null) {
  if (!landmarks || landmarks.length !== 21) return null;
  if (category === 'numbers') return classifyNumber(landmarks);
  if (category === 'everyday') return classifyEveryday(landmarks, motion, context);
  if (!weights) return null;
  const points = normalize(landmarks, width, height);
  if (!points) return null;
  let input = points.map((x, i) => (x - weights.batch.mean[i]) / Math.sqrt(weights.batch.variance[i] + 0.001) * weights.batch.gamma[i] + weights.batch.beta[i]);
  for (let i = 0; i < weights.layers.length; i++) input = dense(input, weights.layers[i], i === weights.layers.length - 1 ? 'softmax' : 'mish');
  const ordered = input.map((score, index) => ({ letter: LABELS[index], score })).sort((a, b) => b.score - a.score);
  // Geometric checks disambiguate similar handshapes that the small model
  // sometimes confuses (especially U/V/K and S/T/R).
  const geometric = geometricLetter(landmarks);
  if (geometric && (ordered[0].score < 0.9 || geometric.letter === 'R' || geometric.letter === 'U' || geometric.letter === 'V') && !(['S','T'].includes(geometric.letter) && !['S','T','M','N'].includes(ordered[0].letter))) {
    return { ...geometric, alternatives: ordered.slice(0, 3) };
  }
  // J and Z need movement; a static frame alone must not emit those letters.
  return { ...ordered[0], alternatives: ordered.slice(1, 4) };
}

export function fingerStates(landmarks) {
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  return [8, 12, 16, 20].map((tip, i) => distance(landmarks[tip], landmarks[0]) > distance(landmarks[tip - 2], landmarks[0]) * 1.18);
}

export function motionLetter(points, landmarks) {
  if (points.length < 8) return null;
  const start = points[0], end = points[points.length - 1];
  const dx = end.x - start.x, dy = end.y - start.y;
  const spanX = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x));
  const spanY = Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y));
  const fingers = fingerStates(landmarks);
  if (spanX < 0.055 || spanY < 0.055) return null;
  if (fingers[0] && !fingers[1] && !fingers[2] && !fingers[3]) {
    const turns = points.slice(2).filter((p, i) => (p.x - points[i + 1].x) * (points[i + 1].x - points[i].x) < 0).length;
    if (turns >= 1 && dy > 0.045 && spanX > 0.08) return 'Z';
  }
  if (!fingers[0] && !fingers[1] && !fingers[2] && fingers[3] && dy > 0.06 && Math.abs(dx) > 0.035) return 'J';
  return null;
}

function geometricLetter(lm) {
  const d = (a,b) => Math.hypot(lm[a].x-lm[b].x,lm[a].y-lm[b].y);
  const palm = Math.max(d(5,9),0.025);
  const fingers = [8,12,16,20].map(t => d(t,0)/Math.max(d(t-2,0),0.001));
  const [index,middle,ring,pinky] = fingers;
  const gap = d(8,12)/palm, thumbBase = d(4,9)/palm, thumbIndex = d(4,8)/palm, thumbMiddle = d(4,12)/palm;
  if (index > 1.18 && middle > 1.18 && ring < 0.9 && pinky < 0.9) {
    if (thumbBase < 2.5 && gap < 1.5 && lm[8].y < lm[5].y-0.1 && lm[12].y < lm[9].y-0.1) return {letter:'U',score:0.9};
    if (thumbBase < 2.5 && gap >= 1.5 && gap < 5.5 && lm[8].y < lm[5].y-0.1 && lm[12].y < lm[9].y-0.1) return {letter:'V',score:0.9};
    if (thumbBase > 2.5 && gap > 3) {
      if (lm[8].y > lm[5].y+0.12 && lm[12].y > lm[9].y+0.12) return {letter:'P',score:0.82};
      return {letter:'K',score:0.88};
    }
  }
  if (index > 1.18 && middle < 0.95 && ring < 0.9 && pinky < 0.9 && thumbMiddle < 0.8 && thumbBase < 1.2) return {letter:'R',score:0.82};
  if (index > 1.18 && middle < 0.95 && ring < 0.9 && pinky < 0.9 && thumbBase > 2.5 && thumbIndex < 3) {
    if (lm[8].y > lm[5].y+0.2) return {letter:'Q',score:0.85};
    if (Math.abs(lm[8].x-lm[5].x) > Math.abs(lm[8].y-lm[5].y)*1.2) return {letter:'G',score:0.85};
  }
  if (index < 0.9 && middle < 0.9 && ring < 0.9 && pinky < 0.9) {
    if (thumbBase < 1.2 && thumbIndex < 2.5) return {letter:'S',score:0.8};
    if (thumbBase > 1.2 && thumbIndex < 2.5 && thumbMiddle > 3) return {letter:'T',score:0.8};
  }
  return null;
}

const fingerTips = [8, 12, 16, 20];
const fingerBases = [5, 9, 13, 17];

function signGeometry(lm) {
  if (!lm || lm.length !== 21) return null;
  const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const palm = Math.max(d(5, 17), d(0, 9) * 0.22, 0.025);
  const fingers = fingerTips.map(t => d(t, 0) / Math.max(d(t - 2, 0), 0.001));
  const contacts = fingerTips.map(t => d(4, t) / palm);
  const thumbBase = d(4, 5) / palm, thumbPinky = d(4, 17) / palm;
  const thumbSpread = thumbBase > 0.72 && thumbPinky > 1.15 && d(4, 0) / Math.max(d(2, 0), 0.001) > 1.15;
  const dx = fingerTips.reduce((sum, t, i) => sum + lm[t].x - lm[fingerBases[i]].x, 0) / 4;
  const dy = fingerTips.reduce((sum, t, i) => sum + lm[t].y - lm[fingerBases[i]].y, 0) / 4;
  const horizontal = Math.abs(dx) / (Math.abs(dx) + Math.abs(dy) + 0.00001);
  const x = (lm[0].x + lm[9].x) / 2, y = (lm[0].y + lm[9].y) / 2;
  const gap = d(8, 12) / palm;
  const extended = fingers.map(v => v > 1.15);
  const open = fingers.filter(v => v > 1.05).length >= 3 && Math.min(...fingers) > 0.98 && fingers.reduce((sum, value) => sum + value, 0) / 4 > 1.08;
  const noShape = fingers[0] > 0.92 && fingers[1] > 0.85 && (fingers[0] > 1.04 || fingers[1] > 1.04 || fingers[0] + fingers[1] > 1.88) && fingers[2] < 1.08 && fingers[3] < 1.12 && gap < 0.85;
  const fist = fingers[0] < 1.08 && fingers[1] < 1.08 && fingers[2] < 1.12 && fingers[3] < 1.3 && fingers[0] + fingers[1] < 2;
  return { d, palm, fingers, contacts, thumbBase, thumbPinky, thumbSpread, horizontal, x, y, gap, extended, open, noShape, fist };
}

function signPrediction(letter, score, category) { return { letter, score, category, alternatives: [] }; }

export function selectHand(hands, category = 'alphabet') {
  const valid = hands?.filter(hand => hand?.length === 21) || [];
  if (!valid.length) return null;
  if (category === 'alphabet' || valid.length === 1) return valid[0];
  return valid.reduce((best, hand) => (hand[0].y + hand[9].y) / 2 < (best[0].y + best[9].y) / 2 ? hand : best, valid[0]);
}

export function classifyNumber(lm) {
  const g = signGeometry(lm);
  if (!g) return null;
  const [index, middle, ring, pinky] = g.fingers;
  const [i, m, r, p] = g.extended;
  if (g.fingers.every(v => v < 1.1) && g.contacts[0] < 2.8 && g.thumbBase > 0.85 && g.thumbPinky > 1.2) return signPrediction('0', g.contacts[0] < 1.2 ? 0.88 : 0.75, 'numbers');
  const count = g.extended.filter(Boolean).length;
  if (count >= 3) {
    const candidates = g.contacts.map((contact, j) => ({ j, contact, rank: contact + (g.extended[j] ? 0.12 : 0) })).sort((a, b) => a.rank - b.rank);
    const first = candidates[0], second = candidates[1];
    const mcp = g.d(4, fingerBases[first.j]) / g.palm;
    if (first.contact < 0.95 && first.rank < second.rank - 0.08 && first.contact <= mcp * 1.35 + 0.08 && g.extended.filter((_, j) => j !== first.j).filter(Boolean).length >= 2) {
      return signPrediction(['9', '8', '7', '6'][first.j], first.contact < 0.65 ? 0.92 : 0.86, 'numbers');
    }
  }
  if (i && !m && !r && !p && middle < 1.08 && ring < 1.08 && pinky < 1.08) return signPrediction('1', 0.9, 'numbers');
  if (i && m && !r && !p && ring < 1.08 && pinky < 1.08) return signPrediction(g.thumbSpread ? '3' : '2', g.thumbSpread ? 0.91 : 0.9, 'numbers');
  if (i && m && r && p) return signPrediction(g.thumbSpread ? '5' : '4', g.thumbSpread ? 0.93 : 0.9, 'numbers');
  return null;
}

export function wordMotionPoint(lm, time, face = null, hands = []) {
  const g = signGeometry(lm);
  if (!g) return null;
  const f = faceFeatures(lm, face, hands);
  const [i,m,r,p]=g.fingers, ci=g.contacts[0], gap=g.gap;
  const seeCandidate=!!f && Math.abs(f.center.x)>.7 && f.center.y<.8 && f.index.y>-.3 && f.index.y<.5 && ((i>1.08 && m>1.08 && r<1.25 && p<1.25 && gap<.65 && (ci>1.2 || (f.index.y>.35 && Math.abs(f.thumb.x)<.8))) || (i>1.08 && m<1.15 && p>1.2 && gap>.5 && f.index.y<.3 && !g.thumbSpread));
  return { x: g.x, y: g.y, horizontal: g.horizontal, scale: g.palm, open: g.open, fist: g.fist, noShape: g.noShape, contact: Math.min(g.contacts[0], g.contacts[1]), time, face: !!f, wx: f?.center.x ?? 0, wy: f?.center.y ?? 0, ix: f?.index.x ?? 0, iy: f?.index.y ?? 0, tx: f?.thumb.x ?? 0, ty: f?.thumb.y ?? 0, seeCandidate };
}

const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const dist3 = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,(a.z||0)-(b.z||0));
function faceFeatures(lm, face, hands) {
  const g=signGeometry(lm); if(!g || !face?.w || !face?.h) return null;
  const pos=(point)=>({x:(point.x-face.x)/face.w,y:(point.y-face.y)/face.h});
  const index=pos(lm[8]), thumb=pos(lm[4]), wrist=pos(lm[0]);
  const center=pos({x:g.x,y:g.y});
  const other=hands?.find(h=>h?.length===21 && h!==lm && dist(h[0],lm[0])>.025 && dist(h[9],lm[9])>.025);
  const og=other?signGeometry(other):null;
  const otherPos=og?pos({x:og.x,y:og.y}):null;
  const tip3=[8,12,16,20].map(t=>dist3(lm[t],lm[t-3])/Math.max(dist3(lm[t-2],lm[t-3]),.001));
  const curl=[8,12,16,20].map(t=>dist3(lm[t],lm[t-1])/Math.max(dist3(lm[t-1],lm[t-2]),.001));
  return {...g,index,thumb,wrist,center,tip3,curl,spread:dist(lm[8],lm[20])/g.palm,other:otherPos,otherOpen:og?.open||false,otherFist:og?.fist||false,handCount:hands?.filter(h=>h?.length===21).length||1};
}

function faceEveryday(lm, motion, context) {
  const f=faceFeatures(lm,context?.face,context?.hands); if(!f) return null;
  const [i,m,r,p]=f.fingers,[ci,cm,cr,cp]=f.contacts,ix=f.index.x,iy=f.index.y,tx=f.thumb.x,ty=f.thumb.y,wx=f.center.x,wy=f.center.y;
  const ax=Math.abs(ix),aw=Math.abs(wx),at=Math.abs(tx),sp=f.spread, gap=f.gap, hor=f.horizontal;
  const near=(x,low,high)=>x>=low&&x<=high;
  const recent=motion.filter(q=>q.face && q.time>=(motion.at(-1)?.time??0)-1100);
  const spanFace=(key)=>recent.length?Math.max(...recent.map(q=>q[key]??0))-Math.min(...recent.map(q=>q[key]??0)):0;
  const open=f.open, fist=f.fist, thumb=f.thumbSpread;
  const out=(letter,score=.87)=>signPrediction(letter,score,'everyday');
  const two=f.other && f.otherOpen && f.handCount>=2;
  const waving = recent.filter(q=>q.open && q.wy<1 && Math.abs(q.wx)>1 && q.iy<.5).length>=2;
  const seeHistory = recent.filter(q=>q.seeCandidate).length;
  if(i>1.12 && p>1.12 && m<1.05 && r<1.05 && thumb) return out('love',.94);
  if (wy>1.6 && aw>.4 && !(open && ci>2 && hor<.35)) { if(seeHistory>=2 && aw<1.0) return out('see-you-later',.82); return null; }
  if(seeHistory>=2 && aw>.7 && wy<.6 && iy<.3 && (i>1.05 || p>1.2) && gap>.5 && !fist) return out('see-you-later',.86);
  if(waving && aw>.9 && ax>.4 && iy>.25 && wy<1.2 && f.noShape) return out('bye',.85);
  if(waving && aw>.65 && wy<1.4 && iy>.8 && ci<.5 && open) return out('bye',.85);
  if(two && open && near(wy,-.3,.75) && near(f.other.y,-.3,.85) && Math.abs(f.other.x-wx)>.9 && ax<1.4) return out('sleep',.93);
  if(open && wy>1.0 && wy<2.3 && f.other && near(f.other.y,1.0,2.3) && Math.abs(f.other.x-wx)<1.2 && gap<.45 && ci>.7 && ci<1.6 && cp<1.0) return out('more',.9);
  if(open && wy>1.1 && wy<2.4 && aw<.8 && gap<.32 && ci>.7 && ci<1.5 && cp<1.0) return out('more',.86);
  if(fist && aw<.75 && wy>1.0 && wy<2.4 && iy>.75) {
    if(ci>.82 || f.tip3[0]>1.0) return out('help',.9);
    if(ci<.88 || f.tip3[0]<.95) return out('sorry',.9);
  }
  if(i<1.2 && m<1.4 && r<1.4 && p>1.12 && at>1.0 && ax>.7 && near(iy,-.3,.5) && wy<.9) return out('why',.89);
  if(i>1.15 && m<1.1 && r<1.1 && p<1.1 && at>1 && ax>.7 && iy<.05 && wy<.4 && gap>.8) return out('why',.88);
  if(i>1.15 && m>1.15 && r<1.15 && p<1.25 && gap<.65 && iy<-.25 && aw>.65 && wy<.3) return out('uncle',.91);
  if(i>1.08 && m>1.08 && r<1.25 && p<1.25 && gap<.65 && ci>1.2 && aw>.75 && ((ax>.4 && at>.7) || (ax>.25 && at>.8 && sp>1.3)) && (iy<.15 || (iy<.3 && sp>1.4 && at>1 && gap<.2)) && wy<.45 && sp>1.0) return out('see-you-later',.9);
  if(i>1.08 && m<1.15 && r<1.2 && p<1.1 && aw>.75 && ((ax>.25 && at>.7) || (ax>.1 && at>.9 && ci>2)) && iy<.45 && wy<.6 && (thumb || hor>.6) && (i>1.15 || ci>1.0 || (gap>.4 && i>1.08 && cm>.65))) return out('see-you-later',.9);
  if(i>1.12 && m<1.12 && r<1.1 && p<1.1 && ax>.8 && near(iy,-.25,.45) && wy>.25 && wy<1.0 && (cm<.65 || gap>.65)) return out('where',.9);
  if(i>1.1 && m<1.12 && r<1.12 && p<1.12 && ax<.6 && near(iy,.0,.6) && wy>.15 && wy<.8) return out(iy<.28 && hor>.65?'say':'shh',.88);
  if(!open && ax<.65 && near(iy,.15,.55) && wy>.2 && wy<.8 && ci<.75 && cm<.8 && hor<.85 && gap<.75 && sp>1.0) return out('who',.88);
  if(!open && ax<.6 && near(iy,.65,1.3) && wy>.4 && wy<1.15 && i>.65 && m>.65 && r>.65 && p>.65 && gap>.3 && sp>.9 && ci>.5) return out('water',.88);
  if(!open && ax<.6 && near(iy,.4,.8) && wy>.4 && wy<.9 && ci<.4 && i<1.1 && sp<1.2) return out('i-miss-you',.88);
  if(waving && aw>1.1 && ax>.8 && near(iy,.1,.45) && wy>.4 && wy<.9 && ci>.65 && ci<1.4) return out('bye',.88);
  if(f.noShape && (ci<.8 || cm<.8) && aw>1.0 && ax>.8 && iy>.25 && (ci<.65 || cm<.65)) return out('no',.89);
  if(fist && aw>.65 && aw<1.65 && wy>.15 && wy<.75 && iy<.4 && ax<1.15 && at<1.05) return out('aunt',.88);
  if(!open && i<1.18 && m<1.18 && r<1.22 && p<1.22 && aw>.65 && aw<1.65 && wy>.15 && wy<.75 && iy<.4 && ax<.95 && at<1.05 && ci>.5) return out('aunt',.82);
  if(fist && (aw>1.05 || iy>.35)) return out('yes',.9);
  if(f.noShape && (ci<.8 || cm<.8) && (aw>1.0 || wy>.5) && iy>.25) return out('no',.89);
  if(open && near(wy,-.2,.2) && near(iy,-.35,.15) && ax<.8 && aw>.8 && sp>1.1 && (gap>.25 || ci<1.1) && hor>.3) return out('drink',.88);
  if(open && wy<.65 && iy<-.3 && ax>.5 && aw>1.3 && sp>1.45 && (cp>1.8 || ci>1.2)) {
    if(aw>1.55 || (aw>1.45 && spanFace('wx')>.65)) return out('grandpa',.91);
  }
  if(open && wy<.2 && iy<-.45 && ax>.4 && aw>.6 && (sp>1.5 || ci>1.3) && cp>1.8) return out('dad',.91);
  if(open && wy<.8 && near(iy,-.2,.3) && aw>.6 && sp>1.05 && ci>1.0 && i>1.2 && m>1.18 && r>1.15 && ty>.0 && ty<.5 && (aw>1.0 || (ci>2.2 && gap<.35 && ty>.1))) return out('grandma',.9);
  if(open && wy<.75 && near(iy,-.35,.05) && ax<.8 && at<.8 && near(ty,-.15,.32) && ci>.9 && sp>1.2 && (ci>1.0 || sp>1.5) && cp<2.4) return out('mom',.9);
  if(open && wy<.4 && iy<-.15 && aw>.65 && sp<1.6 && cp>1.8 && hor<.3) return out('listen',.9);
  if(open && wy<.45 && iy<-.15 && aw>.8 && sp<1.65 && cp<2.0 && ci<1.4 && gap<.75) return out('hello',.9);
  if(i>1.15 && m<1.12 && r<1.12 && p<1.15 && ax<.6 && near(iy,-.35,.2) && wy<.6 && (gap>.65 || sp>1.5)) return out('mad',.89);
  if(!open && i>1.12 && (m<1.12||r<1.12) && ax<.6 && near(iy,-.35,.25) && wy<.6 && (f.tip3[1]<1.4 || f.tip3[2]<1.4)) return out('mad',.88);
  if(open && near(wy,.2,.85) && near(iy,-.2,.3) && ax<.65 && ci>1.1 && cp>1.8 && sp>1.8 && hor<.6) return out('talk',.89);
  if(open && near(wy,.3,.8) && near(iy,.0,.5) && ax<.6 && aw<.75 && gap>.8 && ci>2.5 && sp<1.8 && hor<.6) return out('thank-you',.86);
  if(open && near(wy,.2,.8) && near(iy,-.1,.2) && ax<.75 && aw>.7 && gap<.4 && sp<1.15 && (ci<1.5 || (sp<.9 && gap<.35 && ci<2.2)) && hor>.4) return out('eat',.88);
  if(open && near(wy,-.2,.15) && near(iy,-.35,.2) && ax<.8 && sp>1.1 && (gap>.3 || ci<1.1) && hor>.3) return out('drink',.88);
  if(open && wy>.45 && wy<1.3 && aw>.75 && at>.6 && ci>1.8 && hor>.45 && sp<1.6 && iy>.15) return out('happy',.89);
  if(open && wy>.45 && wy<1.3 && aw>.64 && ci>2.5 && hor>.8 && sp>1.5) return out('happy',.88);
  if(open && near(wy,.3,.8) && near(iy,.0,.55) && ax<.6 && ci>1.5 && hor>.5 && sp<1.5 && (sp>.9 || (sp>.6 && ci>2.5 && gap>.3)) && gap<.75 && (gap>.3 || ci>2.2 || gap>.2)) return out('good-luck',.88);
  if(open && near(wy,.4,.9) && near(iy,.15,.65) && ax<.6 && aw>.35 && gap<.5 && sp<1.2 && ci<2.0 && (sp<1.05 || wy>.5)) return out('i-miss-you',.88);
  if(open && wy>.5 && wy<.8 && iy>.4 && ax<.6 && hor>.5 && sp<1.3 && gap>.45) return out('good-luck',.87);
  if(open && near(wy,.2,.75) && near(iy,.1,.5) && ax<.5 && gap<.45 && cp<.8 && sp>1.05) return out('shh',.88);
  if(!open && ax<.65 && near(iy,.1,.55) && wy>.2 && wy<.8 && ci<.75 && cm<.8 && hor<.85 && gap<.75) return out('who',.88);
  if(open && near(wy,.2,.8) && near(iy,.1,.5) && ax<.6 && gap>.4 && gap<1.0 && ci>.6 && ci<1.3 && hor>.65) return out('say',.88);
  if(open && near(wy,.2,.8) && near(iy,.1,.5) && ax<.6 && ci<.75 && cm<.8 && hor<.85 && gap<.75) return out('who',.88);
  if(!open && ax<.6 && near(iy,.65,1.3) && wy>.4 && wy<1.15 && i>.93 && m>.85 && r>.8 && p>.8 && gap>.35 && sp>1.0) return out('water',.88);
  if(open && near(wy,.45,.95) && near(iy,-.15,.35) && ax>.65 && ci>1.5 && hor<.3) return out('bad',.88);
  if(open && wy<.5 && iy<.1 && ax>.2 && hor<.3 && ci>.8 && cp>1.8 && ax>.3) return out('bad',.86);
  if(open && wy>1.4 && aw>.65 && ci>2.0 && hor<.35) return out('bad',.88);
  if(open && wy>1.1 && wy<2.3 && aw<.8 && hor<.65 && ci>.9 && ci<1.8 && gap>.25 && gap<.75) return out('good',.89);
  if(open && wy>.8 && wy<1.65 && aw<.45 && hor>.65 && ci>.7 && ci<1.8 && gap>.3 && gap<1.1 && sp>.75) return out('stop',.88);
  if(open && wy>.65 && wy<1.5 && aw<.75 && hor>.75 && ci>1.8) return out('please',.9);
  if(open && wy>.45 && wy<1.3 && aw>.6 && aw<1.6 && ci>1.8 && hor>.45 && sp<1.6 && iy>.2 && aw>.7) return out('happy',.88);
  if(open && wy>.55 && wy<1.25 && aw>.6 && aw<1.6 && sp>1.7 && ci<1.8 && gap>.4) return out('what',.89);
  if(open && wy>.3 && wy<1.0 && aw>.8 && ax>.55 && iy>-.1 && sp<1.65 && gap<.75 && ci<1.4 && (waving || ci<.7)) return out('bye',.88);
  if(open && wy>.8 && wy<1.3 && aw>.45 && aw<.8 && ax<.7 && iy>.4 && iy<.9 && ci<1.8 && hor>.5 && gap>.4 && sp<1.6) return out('thank-you',.88);
  if(open && wy>.3 && wy<.95 && aw<.8 && ax<.7 && iy>.0 && iy<.5 && ci<1.5 && hor<.65 && sp<1.6) return out('thank-you',.88);
  if(open && wy>.45 && wy<1.0 && ax<.7 && iy>.0 && iy<.5 && ci<1.5 && hor<.65) return out('thank-you',.86);
  return null;
}

function span(points, key) { return Math.max(...points.map(p => p[key])) - Math.min(...points.map(p => p[key])); }
function turns(points, key, minimum) {
  let previous = 0, result = 0;
  for (let i = 1; i < points.length; i++) {
    const delta = points[i][key] - points[i - 1][key];
    if (Math.abs(delta) < minimum) continue;
    const direction = Math.sign(delta);
    if (previous && direction !== previous) result++;
    previous = direction;
  }
  return result;
}

export function classifyEveryday(lm, motion = [], context = null) {
  if (context?.face) return faceEveryday(lm, motion, context);
  const g = signGeometry(lm);
  if (!g) return null;
  const [index, middle, ring, pinky] = g.fingers;
  const recent = motion.filter(p => p.time >= (motion.at(-1)?.time ?? 0) - 1100);
  if (index > 1.12 && pinky > 1.12 && middle < 1.05 && ring < 1.05 && g.thumbSpread) return signPrediction('love', 0.94, 'everyday');
  if (g.noShape) {
    const taps = recent.filter(p => p.noShape);
    const tapping = taps.length >= 4 && Math.min(...taps.map(p => p.contact)) < 0.7 && Math.max(...taps.map(p => p.contact)) > 0.95 && turns(taps, 'contact', 0.15) >= 2;
    if (tapping) return signPrediction('no', 0.93, 'everyday');
    if (Math.min(g.contacts[0], g.contacts[1]) < 0.8) return signPrediction('no', 0.83, 'everyday');
    if (taps.length >= 4 && Math.min(...taps.map(p => p.contact)) < 0.7 && Math.max(...taps.map(p => p.contact)) > 0.95) return signPrediction('no', 0.84, 'everyday');
  }
  if (g.fist) {
    const nods = recent.filter(p => p.fist);
    const nodding = nods.length >= 5 && span(nods, 'y') > 0.025 && span(nods, 'y') > span(nods, 'x') * 0.8 && turns(nods, 'y', 0.008) >= 1;
    return signPrediction('yes', nodding ? 0.93 : 0.82, 'everyday');
  }
  if (g.open) {
    if (g.y > 0.82) return null;
    const open = recent.filter(p => p.open);
    const salute = open.filter(p => p.y < 0.62);
    const outward = open.filter(p => p.y > 0.52 && p.horizontal < 0.82);
    if (salute.length >= 6) {
      const spanX = span(salute, 'x'), spanY = span(salute, 'y');
      if (spanX > 0.085 && spanX > spanY * 1.3 && g.y < 0.72) return signPrediction('hello', 0.93, 'everyday');
    }
    if (outward.length >= 6) {
      const spanX = span(outward, 'x'), spanY = span(outward, 'y');
      if (spanY > 0.075 && spanY > spanX * 1.3 && g.horizontal < 0.82 && g.y > 0.52) return signPrediction('thank-you', 0.91, 'everyday');
    }
    if (g.horizontal > 0.78 && (g.y > 0.52 || g.contacts[0] > 1.3)) {
      const circular = open.length >= 6 && span(open, 'x') > 0.045 && span(open, 'y') > 0.018 && turns(open, 'x', 0.008) >= 1 && turns(open, 'y', 0.006) >= 1;
      return signPrediction('please', circular ? 0.94 : 0.86, 'everyday');
    }
    if (g.horizontal > 0.78) return signPrediction('please', 0.78, 'everyday');
    if (g.y < 0.48 || (g.y < 0.58 && Math.abs(g.x - 0.5) > 0.13)) return signPrediction('hello', 0.79, 'everyday');
    if (g.y >= 0.48 && g.y < 0.8) return signPrediction('thank-you', 0.78, 'everyday');
  }
  return null;
}
