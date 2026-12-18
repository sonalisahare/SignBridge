"""Load only the MediaPipe hand task, without optional plotting/audio/genai imports."""
import importlib
import importlib.machinery
import importlib.util
import sys
import types
from pathlib import Path


def _namespace(name, path):
    spec = importlib.machinery.ModuleSpec(name, loader=None, is_package=True)
    spec.submodule_search_locations = [str(path)]
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    parent_name, _, child = name.rpartition('.')
    if parent_name and parent_name in sys.modules:
        setattr(sys.modules[parent_name], child, module)
    return module


def load():
    if 'mediapipe' in sys.modules:
        return sys.modules['mediapipe']
    spec = importlib.util.find_spec('mediapipe')
    if spec is None or not spec.origin:
        raise ImportError('MediaPipe is not installed.')
    root = Path(spec.origin).parent
    mp = _namespace('mediapipe', root)
    mp.__version__ = '0.10.21'
    python = importlib.import_module('mediapipe.python')
    for name in ('Image', 'ImageFormat', 'ImageFrame', 'Packet', 'Timestamp', 'CalculatorGraph'):
        setattr(mp, name, getattr(python, name))
    importlib.import_module('mediapipe.tasks')
    tasks = _namespace('mediapipe.tasks.python', root / 'tasks' / 'python')
    core = importlib.import_module('mediapipe.tasks.python.core')
    optional = types.ModuleType('mediapipe.tasks.python.core.optional_dependencies')
    optional.doc_controls = types.SimpleNamespace(do_not_generate_docs=lambda value: value)
    sys.modules[optional.__name__] = optional
    core.optional_dependencies = optional
    vision = _namespace('mediapipe.tasks.python.vision', root / 'tasks' / 'python' / 'vision')
    hand = importlib.import_module('mediapipe.tasks.python.vision.hand_landmarker')
    face = importlib.import_module('mediapipe.tasks.python.vision.face_detector')
    vision.FaceDetector = face.FaceDetector
    vision.FaceDetectorOptions = face.FaceDetectorOptions
    vision.FaceDetectorResult = face.FaceDetectorResult
    mode = importlib.import_module('mediapipe.tasks.python.vision.core.vision_task_running_mode')
    vision.HandLandmarker = hand.HandLandmarker
    vision.HandLandmarkerOptions = hand.HandLandmarkerOptions
    vision.HandLandmarkerResult = hand.HandLandmarkerResult
    vision.HandLandmarksConnections = hand.HandLandmarksConnections
    vision.RunningMode = mode.VisionTaskRunningMode
    tasks.vision = vision
    mp.tasks = tasks
    return mp
