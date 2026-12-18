import json
import math
from pathlib import Path

import numpy as np

LABELS = list('ABCDEFGHIJKLMNOPQRSTUVWXYZ')


def normalize(landmarks, width=640, height=480):
    if len(landmarks) != 21:
        return None
    base = landmarks[0]
    points = []
    for point in landmarks:
        points.extend((min(round(point['x']*width),width-1)-min(round(base['x']*width),width-1), min(round(point['y']*height),height-1)-min(round(base['y']*height),height-1)))
    scale=max(abs(value) for value in points)
    return np.array([value/scale for value in points],dtype=np.float32) if scale else None


def _mish(value):
    return value*np.tanh(np.maximum(value,0)+np.log1p(np.exp(-np.abs(value))))


class Classifier:
    def __init__(self, model_dir):
        self.model_dir=Path(model_dir)
        self.weights=json.loads((self.model_dir/'asl-weights.json').read_text(encoding='utf-8'))
        self.interpreter=None
        self.input_index=None
        self.output_index=None
        self.engine='numpy'
        model=self.model_dir/'asl-classifier.tflite'
        if model.exists():
            for name in ('ai_edge_litert','tflite_runtime','tensorflow'):
                try:
                    if name=='ai_edge_litert':
                        from ai_edge_litert.interpreter import Interpreter
                    elif name=='tflite_runtime':
                        from tflite_runtime.interpreter import Interpreter
                    else:
                        from tensorflow.lite.python.interpreter import Interpreter
                    # Read through Python so native libraries never have to open a Unicode Windows path.
                    self.interpreter=Interpreter(model_content=model.read_bytes(),num_threads=2)
                    self.interpreter.allocate_tensors()
                    self.input_index=self.interpreter.get_input_details()[0]['index']
                    self.output_index=self.interpreter.get_output_details()[0]['index']
                    self.engine='tensorflow-lite'
                    break
                except (ImportError, OSError, ValueError):
                    self.interpreter=None

    def _scores(self, features):
        if self.interpreter is not None:
            self.interpreter.set_tensor(self.input_index,features.reshape(1,42))
            self.interpreter.invoke()
            return self.interpreter.get_tensor(self.output_index)[0]
        batch=self.weights['batch']
        value=(features-np.array(batch['mean'],dtype=np.float32))/np.sqrt(np.array(batch['variance'],dtype=np.float32)+0.001)*np.array(batch['gamma'],dtype=np.float32)+np.array(batch['beta'],dtype=np.float32)
        for index,layer in enumerate(self.weights['layers']):
            value=np.matmul(value,np.array(layer['kernel'],dtype=np.float32))+np.array(layer['bias'],dtype=np.float32)
            if index<len(self.weights['layers'])-1: value=_mish(value)
        value=np.exp(value-np.max(value)); return value/np.sum(value)

    def classify(self, landmarks, width=640, height=480, category='alphabet', motion=None, context=None):
        if not landmarks or len(landmarks)!=21: return None
        if category=='numbers': return classify_number(landmarks)
        if category=='everyday': return classify_everyday(landmarks,motion or [],context)
        features=normalize(landmarks,width,height)
        if features is None: return None
        scores=self._scores(features)
        ordered=sorted([{'letter':letter,'score':float(score)} for letter,score in zip(LABELS,scores)],key=lambda item:item['score'],reverse=True)
        geometric=geometric_letter(landmarks)
        if geometric and (ordered[0]['score']<0.9 or geometric['letter'] in ('R','U','V')) and not (geometric['letter'] in ('S','T') and ordered[0]['letter'] not in ('S','T','M','N')):
            return {**geometric,'alternatives':ordered[:3]}
        return {**ordered[0],'alternatives':ordered[1:4]}


def finger_states(landmarks):
    def distance(a,b): return math.hypot(a['x']-b['x'],a['y']-b['y'])
    return [distance(landmarks[t],landmarks[0])>distance(landmarks[t-2],landmarks[0])*1.18 for t in (8,12,16,20)]


def motion_letter(points, landmarks):
    if len(points)<8: return None
    start,end=points[0],points[-1]; dx=end['x']-start['x']; dy=end['y']-start['y']
    span_x=max(p['x'] for p in points)-min(p['x'] for p in points); span_y=max(p['y'] for p in points)-min(p['y'] for p in points)
    fingers=finger_states(landmarks)
    if span_x<0.055 or span_y<0.055: return None
    if fingers[0] and not fingers[1] and not fingers[2] and not fingers[3]:
        turns=sum((points[i+2]['x']-points[i+1]['x'])*(points[i+1]['x']-points[i]['x'])<0 for i in range(len(points)-2))
        if turns>=1 and dy>0.045 and span_x>0.08: return 'Z'
    if not fingers[0] and not fingers[1] and not fingers[2] and fingers[3] and dy>0.06 and abs(dx)>0.035: return 'J'
    return None


def geometric_letter(lm):
    def d(a,b): return math.hypot(lm[a]['x']-lm[b]['x'],lm[a]['y']-lm[b]['y'])
    palm=max(d(5,9),0.025)
    fingers=[d(t,0)/max(d(t-2,0),0.001) for t in (8,12,16,20)]
    index,middle,ring,pinky=fingers
    gap=d(8,12)/palm; thumb_base=d(4,9)/palm; thumb_index=d(4,8)/palm; thumb_middle=d(4,12)/palm
    if index>1.18 and middle>1.18 and ring<0.9 and pinky<0.9:
        if thumb_base<2.5 and gap<1.5 and lm[8]['y']<lm[5]['y']-0.1 and lm[12]['y']<lm[9]['y']-0.1: return {'letter':'U','score':0.9}
        if thumb_base<2.5 and 1.5<=gap<5.5 and lm[8]['y']<lm[5]['y']-0.1 and lm[12]['y']<lm[9]['y']-0.1: return {'letter':'V','score':0.9}
        if thumb_base>2.5 and gap>3:
            if lm[8]['y']>lm[5]['y']+0.12 and lm[12]['y']>lm[9]['y']+0.12: return {'letter':'P','score':0.82}
            return {'letter':'K','score':0.88}
    if index>1.18 and middle<0.95 and ring<0.9 and pinky<0.9 and thumb_middle<0.8 and thumb_base<1.2: return {'letter':'R','score':0.82}
    if index>1.18 and middle<0.95 and ring<0.9 and pinky<0.9 and thumb_base>2.5 and thumb_index<3:
        if lm[8]['y']>lm[5]['y']+0.2: return {'letter':'Q','score':0.85}
        if abs(lm[8]['x']-lm[5]['x'])>abs(lm[8]['y']-lm[5]['y'])*1.2: return {'letter':'G','score':0.85}
    if index<0.9 and middle<0.9 and ring<0.9 and pinky<0.9:
        if thumb_base<1.2 and thumb_index<2.5: return {'letter':'S','score':0.8}
        if thumb_base>1.2 and thumb_index<2.5 and thumb_middle>3: return {'letter':'T','score':0.8}
    return None


FINGER_TIPS=(8,12,16,20)
FINGER_BASES=(5,9,13,17)


def sign_geometry(lm):
    if not lm or len(lm)!=21: return None
    def d(a,b): return math.hypot(lm[a]['x']-lm[b]['x'],lm[a]['y']-lm[b]['y'])
    palm=max(d(5,17),d(0,9)*0.22,0.025)
    fingers=[d(t,0)/max(d(t-2,0),0.001) for t in FINGER_TIPS]
    contacts=[d(4,t)/palm for t in FINGER_TIPS]
    thumb_base=d(4,5)/palm; thumb_pinky=d(4,17)/palm
    thumb_spread=thumb_base>0.72 and thumb_pinky>1.15 and d(4,0)/max(d(2,0),0.001)>1.15
    dx=sum(lm[t]['x']-lm[b]['x'] for t,b in zip(FINGER_TIPS,FINGER_BASES))/4
    dy=sum(lm[t]['y']-lm[b]['y'] for t,b in zip(FINGER_TIPS,FINGER_BASES))/4
    horizontal=abs(dx)/(abs(dx)+abs(dy)+0.00001)
    x=(lm[0]['x']+lm[9]['x'])/2; y=(lm[0]['y']+lm[9]['y'])/2
    gap=d(8,12)/palm
    extended=[v>1.15 for v in fingers]
    opened=sum(v>1.05 for v in fingers)>=3 and min(fingers)>0.98 and sum(fingers)/4>1.08
    no_shape=fingers[0]>0.92 and fingers[1]>0.85 and (fingers[0]>1.04 or fingers[1]>1.04 or fingers[0]+fingers[1]>1.88) and fingers[2]<1.08 and fingers[3]<1.12 and gap<0.85
    fist=fingers[0]<1.08 and fingers[1]<1.08 and fingers[2]<1.12 and fingers[3]<1.3 and fingers[0]+fingers[1]<2
    return {'d':d,'palm':palm,'fingers':fingers,'contacts':contacts,'thumb_base':thumb_base,'thumb_pinky':thumb_pinky,'thumb_spread':thumb_spread,'horizontal':horizontal,'x':x,'y':y,'gap':gap,'extended':extended,'open':opened,'no_shape':no_shape,'fist':fist}


def sign_prediction(letter,score,category): return {'letter':letter,'score':score,'category':category,'alternatives':[]}


def select_hand(hands,category='alphabet'):
    valid=[hand for hand in (hands or []) if hand and len(hand)==21]
    if not valid: return None
    if category=='alphabet' or len(valid)==1: return valid[0]
    return min(valid,key=lambda hand:(hand[0]['y']+hand[9]['y'])/2)


def classify_number(lm):
    g=sign_geometry(lm)
    if not g: return None
    index,middle,ring,pinky=g['fingers']; i,m,r,p=g['extended']
    if all(v<1.1 for v in g['fingers']) and g['contacts'][0]<2.8 and g['thumb_base']>0.85 and g['thumb_pinky']>1.2: return sign_prediction('0',0.88 if g['contacts'][0]<1.2 else 0.75,'numbers')
    if sum(g['extended'])>=3:
        candidates=sorted([{'j':j,'contact':contact,'rank':contact+(0.12 if g['extended'][j] else 0)} for j,contact in enumerate(g['contacts'])],key=lambda item:item['rank'])
        first,second=candidates[:2]; mcp=g['d'](4,FINGER_BASES[first['j']])/g['palm']
        if first['contact']<0.95 and first['rank']<second['rank']-0.08 and first['contact']<=mcp*1.35+0.08 and sum(v for j,v in enumerate(g['extended']) if j!=first['j'])>=2:
            return sign_prediction(('9','8','7','6')[first['j']],0.92 if first['contact']<0.65 else 0.86,'numbers')
    if i and not m and not r and not p and middle<1.08 and ring<1.08 and pinky<1.08: return sign_prediction('1',0.9,'numbers')
    if i and m and not r and not p and ring<1.08 and pinky<1.08: return sign_prediction('3' if g['thumb_spread'] else '2',0.91 if g['thumb_spread'] else 0.9,'numbers')
    if i and m and r and p: return sign_prediction('5' if g['thumb_spread'] else '4',0.93 if g['thumb_spread'] else 0.9,'numbers')
    return None


def word_motion_point(lm,timestamp,face=None,hands=None):
    g=sign_geometry(lm)
    if not g: return None
    f=face_features(lm,face,hands)
    i,m,r,p=g['fingers']; ci=g['contacts'][0]; gap=g['gap']
    see_candidate=bool(f and abs(f['center']['x'])>.7 and f['center']['y']<.8 and -.3<f['index']['y']<.5 and ((i>1.08 and m>1.08 and r<1.25 and p<1.25 and gap<.65 and (ci>1.2 or (f['index']['y']>.35 and abs(f['thumb']['x'])<.8))) or (i>1.08 and m<1.15 and p>1.2 and gap>.5 and f['index']['y']<.3 and not g['thumb_spread'])))
    return {'x':g['x'],'y':g['y'],'horizontal':g['horizontal'],'scale':g['palm'],'open':g['open'],'fist':g['fist'],'noShape':g['no_shape'],'contact':min(g['contacts'][0],g['contacts'][1]),'time':timestamp,'face':bool(f),'wx':f['center']['x'] if f else 0,'wy':f['center']['y'] if f else 0,'ix':f['index']['x'] if f else 0,'iy':f['index']['y'] if f else 0,'tx':f['thumb']['x'] if f else 0,'ty':f['thumb']['y'] if f else 0,'seeCandidate':see_candidate}


def _distance(a,b,three=False): return math.hypot(a['x']-b['x'],a['y']-b['y'],(a.get('z',0)-b.get('z',0)) if three else 0)


def face_features(lm,face,hands):
    g=sign_geometry(lm)
    if not g or not face or not face.get('w') or not face.get('h'): return None
    def pos(point): return {'x':(point['x']-face['x'])/face['w'],'y':(point['y']-face['y'])/face['h']}
    index=pos(lm[8]); thumb=pos(lm[4]); wrist=pos(lm[0]); center=pos({'x':g['x'],'y':g['y']})
    other=next((h for h in (hands or []) if h and len(h)==21 and h is not lm and _distance(h[0],lm[0])>.025 and _distance(h[9],lm[9])>.025),None)
    og=sign_geometry(other) if other else None; other_pos=pos({'x':og['x'],'y':og['y']}) if og else None
    tip3=[_distance(lm[t],lm[t-3],True)/max(_distance(lm[t-2],lm[t-3],True),.001) for t in (8,12,16,20)]
    curl=[_distance(lm[t],lm[t-1],True)/max(_distance(lm[t-1],lm[t-2],True),.001) for t in (8,12,16,20)]
    return {**g,'index':index,'thumb':thumb,'wrist':wrist,'center':center,'tip3':tip3,'curl':curl,'spread':_distance(lm[8],lm[20])/g['palm'],'other':other_pos,'otherOpen':og['open'] if og else False,'otherFist':og['fist'] if og else False,'handCount':sum(bool(h and len(h)==21) for h in (hands or [])) or 1}


def face_everyday(lm,motion,context):
    f=face_features(lm,context.get('face'),context.get('hands')) if context else None
    if not f: return None
    i,m,r,p=f['fingers']; ci,cm,cr,cp=f['contacts']; ix=f['index']['x']; iy=f['index']['y']; tx=f['thumb']['x']; ty=f['thumb']['y']; wx=f['center']['x']; wy=f['center']['y']
    ax=abs(ix); aw=abs(wx); at=abs(tx); sp=f['spread']; gap=f['gap']; hor=f['horizontal']; opened=f['open']; fist=f['fist']; thumb=f['thumb_spread']
    def near(value,low,high): return low<=value<=high
    recent=[q for q in motion if q.get('face') and q['time']>=(motion[-1]['time'] if motion else 0)-1100]
    def span_face(key): return max(q.get(key,0) for q in recent)-min(q.get(key,0) for q in recent) if recent else 0
    def out(letter,score=.87): return sign_prediction(letter,score,'everyday')
    two=f['other'] and f['otherOpen'] and f['handCount']>=2
    waving=sum(bool(q.get('open') and q.get('wy',0)<1 and abs(q.get('wx',0))>1 and q.get('iy',0)<.5) for q in recent)>=2
    see_history=sum(bool(q.get('seeCandidate')) for q in recent)
    if i>1.12 and p>1.12 and m<1.05 and r<1.05 and thumb: return out('love',.94)
    if wy>1.6 and aw>.4 and not (opened and ci>2 and hor<.35):
        if see_history>=2 and aw<1.0: return out('see-you-later',.82)
        return None
    if see_history>=2 and aw>.7 and wy<.6 and iy<.3 and (i>1.05 or p>1.2) and gap>.5 and not fist: return out('see-you-later',.86)
    if waving and aw>.9 and ax>.4 and iy>.25 and wy<1.2 and f['no_shape']: return out('bye',.85)
    if waving and aw>.65 and wy<1.4 and iy>.8 and ci<.5 and opened: return out('bye',.85)
    if two and opened and near(wy,-.3,.75) and near(f['other']['y'],-.3,.85) and abs(f['other']['x']-wx)>.9 and ax<1.4: return out('sleep',.93)
    if opened and 1.0<wy<2.3 and f['other'] and near(f['other']['y'],1.0,2.3) and abs(f['other']['x']-wx)<1.2 and gap<.45 and .7<ci<1.6 and cp<1.0: return out('more',.9)
    if opened and 1.1<wy<2.4 and aw<.8 and gap<.32 and .7<ci<1.5 and cp<1.0: return out('more',.86)
    if fist and aw<.75 and 1.0<wy<2.4 and iy>.75:
        if ci>.82 or f['tip3'][0]>1.0: return out('help',.9)
        if ci<.88 or f['tip3'][0]<.95: return out('sorry',.9)
    if i<1.2 and m<1.4 and r<1.4 and p>1.12 and at>1.0 and ax>.7 and near(iy,-.3,.5) and wy<.9: return out('why',.89)
    if i>1.15 and m<1.1 and r<1.1 and p<1.1 and at>1 and ax>.7 and iy<.05 and wy<.4 and gap>.8: return out('why',.88)
    if i>1.15 and m>1.15 and r<1.15 and p<1.25 and gap<.65 and iy<-.25 and aw>.65 and wy<.3: return out('uncle',.91)
    if i>1.08 and m>1.08 and r<1.25 and p<1.25 and gap<.65 and ci>1.2 and aw>.75 and ((ax>.4 and at>.7) or (ax>.25 and at>.8 and sp>1.3)) and (iy<.15 or (iy<.3 and sp>1.4 and at>1 and gap<.2)) and wy<.45 and sp>1.0: return out('see-you-later',.9)
    if i>1.08 and m<1.15 and r<1.2 and p<1.1 and aw>.75 and ((ax>.25 and at>.7) or (ax>.1 and at>.9 and ci>2)) and iy<.45 and wy<.6 and (thumb or hor>.6) and (i>1.15 or ci>1.0 or (gap>.4 and i>1.08 and cm>.65)): return out('see-you-later',.9)
    if i>1.12 and m<1.12 and r<1.1 and p<1.1 and ax>.8 and near(iy,-.25,.45) and .25<wy<1.0 and (cm<.65 or gap>.65): return out('where',.9)
    if i>1.1 and m<1.12 and r<1.12 and p<1.12 and ax<.6 and near(iy,.0,.6) and .15<wy<.8: return out('say' if iy<.28 and hor>.65 else 'shh',.88)
    if not opened and ax<.65 and near(iy,.15,.55) and .2<wy<.8 and ci<.75 and cm<.8 and hor<.85 and gap<.75 and sp>1.0: return out('who',.88)
    if not opened and ax<.6 and near(iy,.65,1.3) and .4<wy<1.15 and i>.65 and m>.65 and r>.65 and p>.65 and gap>.3 and sp>.9 and ci>.5: return out('water',.88)
    if not opened and ax<.6 and near(iy,.4,.8) and .4<wy<.9 and ci<.4 and i<1.1 and sp<1.2: return out('i-miss-you',.88)
    if waving and aw>1.1 and ax>.8 and near(iy,.1,.45) and .4<wy<.9 and .65<ci<1.4: return out('bye',.88)
    if f['no_shape'] and (ci<.8 or cm<.8) and aw>1.0 and ax>.8 and iy>.25 and (ci<.65 or cm<.65): return out('no',.89)
    if fist and .65<aw<1.65 and .15<wy<.75 and iy<.4 and ax<1.15 and at<1.05: return out('aunt',.88)
    if not opened and i<1.18 and m<1.18 and r<1.22 and p<1.22 and .65<aw<1.65 and .15<wy<.75 and iy<.4 and ax<.95 and at<1.05 and ci>.5: return out('aunt',.82)
    if fist and (aw>1.05 or iy>.35): return out('yes',.9)
    if f['no_shape'] and (ci<.8 or cm<.8) and (aw>1.0 or wy>.5) and iy>.25: return out('no',.89)
    if opened and near(wy,-.2,.2) and near(iy,-.35,.15) and ax<.8 and aw>.8 and sp>1.1 and (gap>.25 or ci<1.1) and hor>.3: return out('drink',.88)
    if opened and wy<.65 and iy<-.3 and ax>.5 and aw>1.3 and sp>1.45 and (cp>1.8 or ci>1.2):
        if aw>1.55 or (aw>1.45 and span_face('wx')>.65): return out('grandpa',.91)
    if opened and wy<.2 and iy<-.45 and ax>.4 and aw>.6 and (sp>1.5 or ci>1.3) and cp>1.8: return out('dad',.91)
    if opened and wy<.8 and near(iy,-.2,.3) and aw>.6 and sp>1.05 and ci>1.0 and i>1.2 and m>1.18 and r>1.15 and .0<ty<.5 and (aw>1.0 or (ci>2.2 and gap<.35 and ty>.1)): return out('grandma',.9)
    if opened and wy<.75 and near(iy,-.35,.05) and ax<.8 and at<.8 and near(ty,-.15,.32) and ci>.9 and sp>1.2 and (ci>1.0 or sp>1.5) and cp<2.4: return out('mom',.9)
    if opened and wy<.4 and iy<-.15 and aw>.65 and sp<1.6 and cp>1.8 and hor<.3: return out('listen',.9)
    if opened and wy<.45 and iy<-.15 and aw>.8 and sp<1.65 and cp<2.0 and ci<1.4 and gap<.75: return out('hello',.9)
    if i>1.15 and m<1.12 and r<1.12 and p<1.15 and ax<.6 and near(iy,-.35,.2) and wy<.6 and (gap>.65 or sp>1.5): return out('mad',.89)
    if not opened and i>1.12 and (m<1.12 or r<1.12) and ax<.6 and near(iy,-.35,.25) and wy<.6 and (f['tip3'][1]<1.4 or f['tip3'][2]<1.4): return out('mad',.88)
    if opened and near(wy,.2,.85) and near(iy,-.2,.3) and ax<.65 and ci>1.1 and cp>1.8 and sp>1.8 and hor<.6: return out('talk',.89)
    if opened and near(wy,.3,.8) and near(iy,.0,.5) and ax<.6 and aw<.75 and gap>.8 and ci>2.5 and sp<1.8 and hor<.6: return out('thank-you',.86)
    if opened and near(wy,.2,.8) and near(iy,-.1,.2) and ax<.75 and aw>.7 and gap<.4 and sp<1.15 and (ci<1.5 or (sp<.9 and gap<.35 and ci<2.2)) and hor>.4: return out('eat',.88)
    if opened and near(wy,-.2,.15) and near(iy,-.35,.2) and ax<.8 and sp>1.1 and (gap>.3 or ci<1.1) and hor>.3: return out('drink',.88)
    if opened and .45<wy<1.3 and aw>.75 and at>.6 and ci>1.8 and hor>.45 and sp<1.6 and iy>.15: return out('happy',.89)
    if opened and .45<wy<1.3 and aw>.64 and ci>2.5 and hor>.8 and sp>1.5: return out('happy',.88)
    if opened and near(wy,.3,.8) and near(iy,.0,.55) and ax<.6 and ci>1.5 and hor>.5 and sp<1.5 and (sp>.9 or (sp>.6 and ci>2.5 and gap>.3)) and gap<.75 and (gap>.3 or ci>2.2 or gap>.2): return out('good-luck',.88)
    if opened and near(wy,.4,.9) and near(iy,.15,.65) and ax<.6 and aw>.35 and gap<.5 and sp<1.2 and ci<2.0 and (sp<1.05 or wy>.5): return out('i-miss-you',.88)
    if opened and .5<wy<.8 and iy>.4 and ax<.6 and hor>.5 and sp<1.3 and gap>.45: return out('good-luck',.87)
    if opened and near(wy,.2,.75) and near(iy,.1,.5) and ax<.5 and gap<.45 and cp<.8 and sp>1.05: return out('shh',.88)
    if not opened and ax<.65 and near(iy,.1,.55) and .2<wy<.8 and ci<.75 and cm<.8 and hor<.85 and gap<.75: return out('who',.88)
    if opened and near(wy,.2,.8) and near(iy,.1,.5) and ax<.6 and .4<gap<1.0 and .6<ci<1.3 and hor>.65: return out('say',.88)
    if opened and near(wy,.2,.8) and near(iy,.1,.5) and ax<.6 and ci<.75 and cm<.8 and hor<.85 and gap<.75: return out('who',.88)
    if not opened and ax<.6 and near(iy,.65,1.3) and .4<wy<1.15 and i>.93 and m>.85 and r>.8 and p>.8 and gap>.35 and sp>1.0: return out('water',.88)
    if opened and near(wy,.45,.95) and near(iy,-.15,.35) and ax>.65 and ci>1.5 and hor<.3: return out('bad',.88)
    if opened and wy<.5 and iy<.1 and ax>.3 and hor<.3 and ci>.8 and cp>1.8: return out('bad',.86)
    if opened and wy>1.4 and aw>.65 and ci>2.0 and hor<.35: return out('bad',.88)
    if opened and 1.1<wy<2.3 and aw<.8 and hor<.65 and .9<ci<1.8 and .25<gap<.75: return out('good',.89)
    if opened and .8<wy<1.65 and aw<.45 and hor>.65 and .7<ci<1.8 and .3<gap<1.1 and sp>.75: return out('stop',.88)
    if opened and .65<wy<1.5 and aw<.75 and hor>.75 and ci>1.8: return out('please',.9)
    if opened and .45<wy<1.3 and .7<aw<1.6 and ci>1.8 and hor>.45 and sp<1.6 and iy>.2: return out('happy',.88)
    if opened and .55<wy<1.25 and .6<aw<1.6 and sp>1.7 and ci<1.8 and gap>.4: return out('what',.89)
    if opened and .3<wy<1.0 and aw>.8 and ax>.55 and iy>-.1 and sp<1.65 and gap<.75 and ci<1.4 and (waving or ci<.7): return out('bye',.88)
    if opened and .8<wy<1.3 and .45<aw<.8 and ax<.7 and .4<iy<.9 and ci<1.8 and hor>.5 and gap>.4 and sp<1.6: return out('thank-you',.88)
    if opened and .3<wy<.95 and aw<.8 and ax<.7 and .0<iy<.5 and ci<1.5 and hor<.65 and sp<1.6: return out('thank-you',.88)
    if opened and .45<wy<1.0 and ax<.7 and .0<iy<.5 and ci<1.5 and hor<.65: return out('thank-you',.86)
    return None


def _span(points,key): return max(p[key] for p in points)-min(p[key] for p in points)


def _turns(points,key,minimum):
    previous=0; result=0
    for left,right in zip(points,points[1:]):
        delta=right[key]-left[key]
        if abs(delta)<minimum: continue
        direction=1 if delta>0 else -1
        if previous and direction!=previous: result+=1
        previous=direction
    return result


def classify_everyday(lm,motion=None,context=None):
    if context and context.get('face'): return face_everyday(lm,motion or [],context)
    g=sign_geometry(lm)
    if not g: return None
    index,middle,ring,pinky=g['fingers']; motion=motion or []
    recent=[p for p in motion if p['time']>=(motion[-1]['time'] if motion else 0)-1100]
    if index>1.12 and pinky>1.12 and middle<1.05 and ring<1.05 and g['thumb_spread']: return sign_prediction('love',0.94,'everyday')
    if g['no_shape']:
        taps=[p for p in recent if p['noShape']]
        tapping=len(taps)>=4 and min(p['contact'] for p in taps)<0.7 and max(p['contact'] for p in taps)>0.95 and _turns(taps,'contact',0.15)>=2
        if tapping: return sign_prediction('no',0.93,'everyday')
        if min(g['contacts'][0],g['contacts'][1])<0.8: return sign_prediction('no',0.83,'everyday')
        if len(taps)>=4 and min(p['contact'] for p in taps)<0.7 and max(p['contact'] for p in taps)>0.95: return sign_prediction('no',0.84,'everyday')
    if g['fist']:
        nods=[p for p in recent if p['fist']]
        nodding=len(nods)>=5 and _span(nods,'y')>0.025 and _span(nods,'y')>_span(nods,'x')*0.8 and _turns(nods,'y',0.008)>=1
        return sign_prediction('yes',0.93 if nodding else 0.82,'everyday')
    if g['open']:
        if g['y']>0.82: return None
        opened=[p for p in recent if p['open']]
        salute=[p for p in opened if p['y']<0.62]; outward=[p for p in opened if p['y']>0.52 and p['horizontal']<0.82]
        if len(salute)>=6:
            span_x=_span(salute,'x'); span_y=_span(salute,'y')
            if span_x>0.085 and span_x>span_y*1.3 and g['y']<0.72: return sign_prediction('hello',0.93,'everyday')
        if len(outward)>=6:
            span_x=_span(outward,'x'); span_y=_span(outward,'y')
            if span_y>0.075 and span_y>span_x*1.3 and g['horizontal']<0.82 and g['y']>0.52: return sign_prediction('thank-you',0.91,'everyday')
        if g['horizontal']>0.78 and (g['y']>0.52 or g['contacts'][0]>1.3):
            circular=len(opened)>=6 and _span(opened,'x')>0.045 and _span(opened,'y')>0.018 and _turns(opened,'x',0.008)>=1 and _turns(opened,'y',0.006)>=1
            return sign_prediction('please',0.94 if circular else 0.86,'everyday')
        if g['horizontal']>0.78: return sign_prediction('please',0.78,'everyday')
        if g['y']<0.48 or (g['y']<0.58 and abs(g['x']-0.5)>0.13): return sign_prediction('hello',0.79,'everyday')
        if 0.48<=g['y']<0.8: return sign_prediction('thank-you',0.78,'everyday')
    return None
