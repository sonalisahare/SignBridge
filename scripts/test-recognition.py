"""Recognition regressions for the Python/Windows engine and bundled references."""
import base64
import json
import sys
import tempfile
from pathlib import Path

import cv2

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'python'))
from signbridge.__main__ import Engine
from signbridge.classifier import Classifier, word_motion_point
from signbridge.recognition import Recognition


def image_bytes(path):
    return base64.b64encode(path.read_bytes()).decode('ascii')


def fixture_results(classifier, fixtures):
    output = {}
    for category, items in fixtures.items():
        output[category] = {}
        for name, item in items.items():
            prediction = classifier.classify(item['landmarks'], 640, 480, category, item.get('motion', []))
            assert prediction and prediction['letter'] == name, (category, name, prediction)
            assert prediction['score'] >= 0.7, (category, name, prediction)
            mirrored = [{'x': 1-p['x'], 'y': p['y'], 'z': p.get('z', 0)} for p in item['landmarks']]
            mirrored_prediction = classifier.classify(mirrored, 640, 480, category, item.get('motion', []))
            assert mirrored_prediction and mirrored_prediction['letter'] == name, (category, name, mirrored_prediction)
            output[category][name] = {'letter': prediction['letter'], 'score': prediction['score']}
    return output


def reference_photos(recognition):
    output = {}
    for name in ('hello', 'thank-you', 'yes', 'no', 'love', 'please'):
        result = recognition.analyze_base64(image_bytes(ROOT / 'public' / 'signs' / f'{name}.jpg'), 'everyday')
        prediction = result.get('prediction')
        assert prediction and prediction['letter'] == name, (name, prediction)
        output[name] = {'letter': prediction['letter'], 'score': prediction['score'], 'landmarks': result['landmarks']}
    return output


def reference_videos(recognition):
    output = {}
    for name in ('hello', 'thank-you', 'yes', 'no', 'love', 'please'):
        capture = cv2.VideoCapture(str(ROOT / 'public' / 'signs' / f'{name}.mp4'))
        assert capture.isOpened(), name
        fps = capture.get(cv2.CAP_PROP_FPS)
        count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        motion = []
        predictions = []
        for index in range(0, count, 6):
            capture.set(cv2.CAP_PROP_POS_FRAMES, index)
            ok, frame = capture.read()
            if not ok:
                continue
            result = recognition.analyze(frame, video=False, category='everyday')
            landmarks = result.get('landmarks') or []
            if not landmarks:
                motion = []
                continue
            point = word_motion_point(landmarks, index / fps * 1000)
            if not point or point['y'] > 0.82:
                motion = []
                continue
            motion.append(point)
            motion = [p for p in motion if point['time'] - p['time'] < 1500]
            prediction = recognition.classifier.classify(landmarks, 640, 480, 'everyday', motion)
            if prediction:
                predictions.append({'index': index, 'letter': prediction['letter'], 'score': prediction['score'], 'landmarks': landmarks, 'motion': list(motion)})
        capture.release()
        correct = [p for p in predictions if p['letter'] == name]
        assert len(correct) >= 4, (name, [(p['index'], p['letter'], p['score']) for p in predictions])
        if name != 'love':
            assert any(p['score'] >= 0.9 for p in correct), (name, [(p['index'], p['letter'], p['score']) for p in predictions])
        counts = {letter: sum(p['letter'] == letter for p in predictions) for letter in set(p['letter'] for p in predictions)}
        assert counts[name] == max(counts.values()), (name, counts)
        output[name] = {'correct': len(correct), 'counts': counts, 'best': max(p['score'] for p in correct), 'predictions': predictions}
    return output


def number_proxies(recognition):
    output = {}
    for source, expected in {'O':'0','D':'1','V':'2','B':'4','F':'9'}.items():
        result = recognition.analyze_base64(image_bytes(ROOT / 'public' / 'signs' / f'{source}.jpg'), 'numbers')
        prediction = result.get('prediction')
        assert prediction and prediction['letter'] == expected, (source, expected, prediction)
        output[expected] = {'source': source, 'landmarks': result['landmarks'], 'score': prediction['score']}
    return output


def alphabet_regression(recognition):
    output = {}
    for name in ('A','B','F','I','O','V','W','Y'):
        result = recognition.analyze_base64(image_bytes(ROOT / 'public' / 'signs' / f'{name}.jpg'))
        prediction = result.get('prediction')
        assert prediction and prediction['letter'] == name, (name, prediction)
        output[name] = {'score': prediction['score'], 'landmarks': result['landmarks']}
    return output


class FrameCapture:
    def __init__(self, frame): self.frame = frame
    def read(self): return True, self.frame.copy()
    def release(self): pass


def frame_routing(recognition):
    output = {}
    for category, source, expected in (('everyday','love.jpg','love'), ('numbers','B.jpg','4'), ('alphabet','A.jpg','A')):
        recognition.capture = FrameCapture(cv2.imread(str(ROOT / 'public' / 'signs' / source)))
        accepted = None
        for _ in range(6):
            frame = recognition.frame({'category':category,'confidence':70,'holdTime':0,'autoType':True})
            assert frame['category'] == category
            if frame['accepted']: accepted = frame['accepted']
        assert accepted == expected, (category, expected, accepted)
        output[category] = accepted
        recognition.stop()
    return output


def api_routing(recognition):
    with tempfile.TemporaryDirectory() as directory:
        engine = Engine(Path(directory) / 'recognition.sqlite3', ROOT / 'public' / 'models')
        engine.recognition = recognition
        try:
            for category, source, expected in (('everyday','love.jpg','love'),('numbers','B.jpg','4'),('alphabet','A.jpg','A')):
                result = engine.handle('recognition.analyze', {'image':image_bytes(ROOT / 'public' / 'signs' / source),'category':category})
                assert result['category'] == category and result['prediction']['letter'] == expected, (category, result)
        finally:
            engine.recognition = None
            engine.close()


def main():
    fixtures = json.loads(sys.stdin.read() or '{}')
    recognition = Recognition(ROOT / 'public' / 'models')
    try:
        result = {'fixtures': fixture_results(recognition.classifier, fixtures), 'photos': reference_photos(recognition), 'videos': reference_videos(recognition), 'proxies': number_proxies(recognition), 'alphabet': alphabet_regression(recognition), 'frames': frame_routing(recognition)}
        api_routing(recognition)
        print(json.dumps(result, separators=(',', ':')))
    finally:
        recognition.close()


if __name__ == '__main__':
    main()
