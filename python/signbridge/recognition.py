import base64
import io
import threading
import time
from pathlib import Path

import cv2
import numpy as np

from .classifier import Classifier, finger_states, motion_letter, select_hand, word_motion_point
from .mediapipe_loader import load as load_mediapipe


class Recognition:
    def __init__(self, model_dir):
        self.model_dir=Path(model_dir)
        self.model_bytes=None
        self.classifier=Classifier(model_dir)
        self.capture=None
        self.detector=None
        self.video_detector=None
        self.face_detector=None
        self.video_face_detector=None
        self.face_bytes=None
        self.last_face=None
        self.last_face_time=0
        self.motion=[]
        self.word_motion=[]
        self.last_frame=time.monotonic()
        self.fps=0
        self.timestamp=0
        self.candidate={'letter':'','time':0,'frames':[]}
        self.last_accepted=''
        self.settings={'confidence':70,'holdTime':900,'autoType':True,'category':'alphabet'}
        self.lock=threading.Lock()

    def _detector(self, video=False):
        mp=load_mediapipe()
        from mediapipe.tasks.python import vision
        from mediapipe.tasks.python.core.base_options import BaseOptions
        if video and self.video_detector is not None: return self.video_detector
        if not video and self.detector is not None: return self.detector
        if self.model_bytes is None: self.model_bytes=(self.model_dir/'hand_landmarker.task').read_bytes()
        # MediaPipe's native Windows file reader can fail on non-ASCII user paths.
        options=vision.HandLandmarkerOptions(base_options=BaseOptions(model_asset_buffer=self.model_bytes),running_mode=vision.RunningMode.VIDEO if video else vision.RunningMode.IMAGE,num_hands=2,min_hand_detection_confidence=.6,min_hand_presence_confidence=.6,min_tracking_confidence=.6)
        detector=vision.HandLandmarker.create_from_options(options)
        if video: self.video_detector=detector
        else: self.detector=detector
        return detector

    def _face_detector(self, video=False):
        mp=load_mediapipe()
        from mediapipe.tasks.python import vision
        from mediapipe.tasks.python.core.base_options import BaseOptions
        if video and self.video_face_detector is not None: return self.video_face_detector
        if not video and self.face_detector is not None: return self.face_detector
        if self.face_bytes is None: self.face_bytes=(self.model_dir/'blaze_face_short_range.tflite').read_bytes()
        options=vision.FaceDetectorOptions(base_options=BaseOptions(model_asset_buffer=self.face_bytes),running_mode=vision.RunningMode.VIDEO if video else vision.RunningMode.IMAGE,min_detection_confidence=.4)
        detector=vision.FaceDetector.create_from_options(options)
        if video: self.video_face_detector=detector
        else: self.face_detector=detector
        return detector

    def configure(self, settings=None):
        if isinstance(settings,dict):
            self.settings.update({key:settings[key] for key in ('confidence','holdTime','autoType') if key in settings})
            category=settings.get('category')
            if category in ('alphabet','numbers','everyday') and category!=self.settings['category']:
                self.settings['category']=category
                self.motion=[]; self.word_motion=[]; self.candidate={'letter':'','time':0,'frames':[]}; self.last_accepted=''

    def start(self, index=0, settings=None):
        self.configure(settings); self.stop()
        try:
            self.capture=cv2.VideoCapture(int(index),cv2.CAP_DSHOW) if hasattr(cv2,'CAP_DSHOW') and __import__('sys').platform=='win32' else cv2.VideoCapture(int(index))
            if not self.capture.isOpened():
                self.capture.release(); self.capture=None
                raise RuntimeError('No camera was found. Connect a webcam and allow camera access in Windows privacy settings.')
            self.capture.set(cv2.CAP_PROP_FRAME_WIDTH,1280); self.capture.set(cv2.CAP_PROP_FRAME_HEIGHT,720)
            self.capture.set(cv2.CAP_PROP_FPS,30)
            self._detector(video=True)
            self.motion=[]; self.timestamp=0; self.last_frame=time.monotonic(); self.fps=0
            return {'ok':True,'width':640,'height':480,'engine':'opencv-mediapipe-python'}
        except Exception:
            if self.capture is not None: self.capture.release(); self.capture=None
            raise

    def stop(self):
        if self.capture is not None: self.capture.release(); self.capture=None
        if self.video_detector is not None: self.video_detector.close(); self.video_detector=None
        if self.video_face_detector is not None: self.video_face_detector.close(); self.video_face_detector=None
        self.last_face=None; self.last_face_time=0
        self.motion=[]; self.word_motion=[]; self.candidate={'letter':'','time':0,'frames':[]}; self.last_accepted=''
        return {'ok':True}

    def analyze(self, frame, video=False, encode=False, category=None):
        active_category=category if category in ('alphabet','numbers','everyday') else self.settings['category']
        mp=load_mediapipe()
        if frame is None or frame.size==0: return {'landmarks':[],'prediction':None,'handCount':0,'category':active_category}
        frame=cv2.resize(frame,(640,480),interpolation=cv2.INTER_AREA)
        rgb=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)
        image=mp.Image(image_format=mp.ImageFormat.SRGB,data=rgb)
        detector=self._detector(video=video)
        if video:
            self.timestamp+=max(1,int((time.monotonic()-self.last_frame)*1000)); self.last_frame=time.monotonic()
            result=detector.detect_for_video(image,self.timestamp)
        else: result=detector.detect(image)
        hands=[[{'x':float(p.x),'y':float(p.y),'z':float(p.z)} for p in hand] for hand in (result.hand_landmarks or [])]
        landmarks=select_hand(hands,active_category) or []
        face=None
        if active_category=='everyday':
            try:
                face_detector=self._face_detector(video=video)
                faces=face_detector.detect_for_video(image,self.timestamp) if video else face_detector.detect(image)
                if faces.detections:
                    detection=max(faces.detections,key=lambda item:item.categories[0].score); box=detection.bounding_box
                    face={'x':(box.origin_x+box.width/2)/640,'y':(box.origin_y+box.height/2)/480,'w':box.width/640,'h':box.height/480,'score':float(detection.categories[0].score),'keypoints':[{'x':float(k.x),'y':float(k.y)} for k in (detection.keypoints or [])]}
                    self.last_face=face; self.last_face_time=time.monotonic()
                elif video and self.last_face and time.monotonic()-self.last_face_time<1.5: face=self.last_face
            except (ImportError,OSError,RuntimeError): face=None
        prediction=None
        if landmarks:
            if active_category=='everyday':
                if not video: self.word_motion=[]
                now=time.monotonic()*1000
                point=word_motion_point(landmarks,now,face,hands)
                if point and video:
                    self.word_motion.append(point)
                    self.word_motion=[point for point in self.word_motion if now-point['time']<1500]
                prediction=self.classifier.classify(landmarks,640,480,active_category,self.word_motion,{'face':face,'hands':hands})
            elif active_category=='numbers':
                prediction=self.classifier.classify(landmarks,640,480,active_category)
            else:
                normal=self.classifier.classify(landmarks,640,480)
                mirrored=self.classifier.classify([{'x':1-p['x'],'y':p['y'],'z':p['z']} for p in landmarks],640,480)
                prediction=mirrored if mirrored and normal and mirrored['score']>normal['score'] else normal
                fingers=finger_states(landmarks)
                tip=20 if fingers[3] and not fingers[0] else 8 if fingers[0] and not fingers[1] and not fingers[2] and not fingers[3] else None
                if tip is not None:
                    self.motion.append({'x':landmarks[tip]['x'],'y':landmarks[tip]['y'],'time':time.monotonic()})
                    self.motion=[point for point in self.motion if time.monotonic()-point['time']<1.1]
                else: self.motion=[]
                motion=motion_letter(self.motion,landmarks)
                if motion: prediction={'letter':motion,'score':0.82}
                if prediction and prediction['letter'] in ('J','Z') and not motion: prediction=None
        else: self.motion=[]; self.word_motion=[]
        result={'landmarks':landmarks,'prediction':prediction,'handCount':1 if landmarks else 0,'width':640,'height':480,'engine':self.classifier.engine,'category':active_category}
        if active_category=='everyday': result['face']=face; result['hands']=hands
        if encode:
            ok,encoded=cv2.imencode('.jpg',cv2.resize(frame,(480,360)),[int(cv2.IMWRITE_JPEG_QUALITY),65])
            if ok: result['frame']='data:image/jpeg;base64,'+base64.b64encode(encoded.tobytes()).decode('ascii')
        return result

    def frame(self, settings=None):
        self.configure(settings)
        if self.capture is None: raise RuntimeError('The camera is not running.')
        ok,frame=self.capture.read()
        if not ok: raise RuntimeError('The camera stopped sending frames. Close other camera apps and try again.')
        now=time.monotonic(); delta=now-self.last_frame
        if delta>0: self.fps=round(1/delta)
        result=self.analyze(frame,video=True,encode=True)
        result['fps']=min(30,self.fps)
        prediction=result.get('prediction'); result['accepted']=None; result['detected']=None; result['confidence']=round(prediction['score']*100) if prediction else 0
        if prediction and result['confidence']>=self.settings['confidence']:
            result['detected']=prediction['letter']; letter=prediction['letter']
            if self.candidate['letter']!=letter: self.candidate={'letter':letter,'time':time.monotonic(),'frames':[prediction['score']]}
            else: self.candidate['frames'].append(prediction['score'])
            if len(self.candidate['frames'])>8: self.candidate['frames'].pop(0)
            if len(self.candidate['frames'])>=5 and (time.monotonic()-self.candidate['time'])*1000>=self.settings['holdTime'] and self.settings['autoType'] and self.last_accepted!=letter:
                result['accepted']=letter; self.last_accepted=letter
        else:
            self.candidate={'letter':'','time':0,'frames':[]}
            if not result['handCount']: self.last_accepted=''
        return result

    def analyze_base64(self, data, category=None):
        if ',' in data: data=data.split(',',1)[1]
        raw=base64.b64decode(data)
        from PIL import Image, ImageOps
        try:
            with Image.open(io.BytesIO(raw)) as image:
                image=ImageOps.exif_transpose(image).convert('RGB')
                frame=cv2.cvtColor(np.asarray(image),cv2.COLOR_RGB2BGR)
        except Exception as error: raise ValueError('Could not decode the supplied image.') from error
        return self.analyze(frame,video=False,encode=False,category=category)

    def close(self):
        self.stop()
        if self.detector is not None: self.detector.close(); self.detector=None
        if self.face_detector is not None: self.face_detector.close(); self.face_detector=None
