"""36-sign recognition, reference videos and browser/Python parity. Run via Node or directly."""
import json
import sys
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'python'))
from signbridge.classifier import select_hand,word_motion_point,classify_everyday

FIXTURES=json.loads((ROOT/'scripts'/'recognition-reference-fixtures.json').read_text())


def evaluate(entries,window,mirrored=False):
    a,b=window; motion=[]; predictions=[]
    for e in entries:
        hands=e['hands']; face=e['face']
        if mirrored:
            hands=[[{**p,'x':1-p['x']} for p in h] for h in hands]
            if face: face={**face,'x':1-face['x']}
        lm=select_hand(hands,'everyday')
        if not lm: continue
        point=word_motion_point(lm,e['t']*1000,face,hands)
        if point:
            motion.append(point); motion=[q for q in motion if point['time']-q['time']<1500]
        prediction=classify_everyday(lm,motion,{'face':face,'hands':hands})
        if a<=e['t']<=b:
            predictions.append({'t':e['t'],'letter':prediction['letter'] if prediction else None,'score':prediction['score'] if prediction else 0})
    return predictions


def media():
    import cv2
    from signbridge.mediapipe_loader import load
    mp=load()
    from mediapipe.tasks.python import vision
    from mediapipe.tasks.python.core.base_options import BaseOptions
    options=lambda name:BaseOptions(model_asset_buffer=(ROOT/'public'/'models'/name).read_bytes())
    hand=vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(base_options=options('hand_landmarker.task'),running_mode=vision.RunningMode.IMAGE,num_hands=2,min_hand_detection_confidence=.5,min_hand_presence_confidence=.5))
    face_detector=vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=options('blaze_face_short_range.tflite'),min_detection_confidence=.4))
    result={}
    try:
        for slug,fixture in FIXTURES.items():
            capture=cv2.VideoCapture(str(ROOT/'public'/'signs'/f'{slug}.mp4')); assert capture.isOpened(),slug
            fps=capture.get(cv2.CAP_PROP_FPS); count=int(capture.get(cv2.CAP_PROP_FRAME_COUNT)); entries=[]; last_face=None
            for index in range(0,count,max(1,round(fps/12))):
                timestamp=index/fps
                if timestamp<max(0,fixture['window'][0]-1.1) or timestamp>fixture['window'][1]: continue
                capture.set(cv2.CAP_PROP_POS_FRAMES,index); ok,frame=capture.read()
                if not ok: continue
                frame=cv2.resize(frame,(640,480)); image=mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))
                detected=hand.detect(image); faces=face_detector.detect(image); hands=[[{'x':p.x,'y':p.y,'z':p.z} for p in h] for h in (detected.hand_landmarks or [])]
                face=None
                if faces.detections:
                    d=max(faces.detections,key=lambda item:item.categories[0].score); b=d.bounding_box
                    face={'x':(b.origin_x+b.width/2)/640,'y':(b.origin_y+b.height/2)/480,'w':b.width/640,'h':b.height/480,'score':d.categories[0].score}; last_face=face
                elif last_face: face=last_face
                if hands: entries.append({'t':timestamp,'face':face,'hands':hands})
            capture.release(); predictions=evaluate(entries,fixture['window']); counts=Counter(p['letter'] for p in predictions)
            assert counts[slug]>=4,(slug,counts)
            assert counts[slug]>max((v for k,v in counts.items() if k!=slug),default=0),(slug,counts)
            result[slug]={'correct':counts[slug],'frames':len(predictions),'counts':dict(counts)}
    finally: hand.close(); face_detector.close()
    return result


def main():
    output={'fixtures':{},'media':None}
    assert len(FIXTURES)==36
    for slug,fixture in FIXTURES.items():
        predictions=evaluate(fixture['frames'],fixture['window']); mirrored=evaluate(fixture['frames'],fixture['window'],True)
        counts=Counter(p['letter'] for p in predictions); mc=Counter(p['letter'] for p in mirrored)
        assert counts[slug]>=4,(slug,counts)
        assert counts[slug]>max((v for k,v in counts.items() if k!=slug),default=0),(slug,counts)
        assert mc[slug]>=4,(slug,mc)
        assert mc[slug]>max((v for k,v in mc.items() if k!=slug),default=0),(slug,mc)
        assert [(p['letter'],p['score']) for p in predictions]==[(p['letter'],p['score']) for p in mirrored],(slug,predictions,mirrored)
        output['fixtures'][slug]={'predictions':predictions,'mirrored':mirrored,'counts':dict(counts)}
    if '--media' in sys.argv: output['media']=media()
    print(json.dumps(output,separators=(',',':')))

if __name__=='__main__': main()
