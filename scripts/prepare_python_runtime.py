"""Prepare a curated Windows x64 Python 3.11 runtime for the portable executable."""
import json
import os
import shutil
import tarfile
import urllib.request
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
CACHE=ROOT/'.cache'/'python-wheels'
OUT=ROOT/'.cache'/'python-runtime'
SITE=OUT/'Lib'/'site-packages'
CACHE.mkdir(parents=True,exist_ok=True)

WHEELS={
 'numpy':('1.26.4','numpy-1.26.4-cp311-cp311-win_amd64.whl'),
 'opencv-python-headless':('4.10.0.84','opencv_python_headless-4.10.0.84-cp37-abi3-win_amd64.whl'),
 'mediapipe':('0.10.21','mediapipe-0.10.21-cp311-cp311-win_amd64.whl'),
 'ai-edge-litert':('2.4.1','ai_edge_litert-2.4.1-cp311-cp311-win_amd64.whl'),
 'Pillow':('10.4.0','pillow-10.4.0-cp311-cp311-win_amd64.whl'),
 'customtkinter':('5.2.2','customtkinter-5.2.2-py3-none-any.whl'),
 'darkdetect':('0.8.0','darkdetect-0.8.0-py3-none-any.whl'),
 'packaging':('24.2','packaging-24.2-py3-none-any.whl'),
 'pyttsx3':('2.99','pyttsx3-2.99-py3-none-any.whl'),
 'comtypes':('1.4.11','comtypes-1.4.11-py3-none-any.whl'),
 'pywin32':('308','pywin32-308-cp311-cp311-win_amd64.whl'),
 'absl-py':('2.1.0','absl_py-2.1.0-py3-none-any.whl'),
 'attrs':('24.2.0','attrs-24.2.0-py3-none-any.whl'),
 'flatbuffers':('24.3.25','flatbuffers-24.3.25-py2.py3-none-any.whl'),
 'protobuf':('4.25.5','protobuf-4.25.5-cp310-abi3-win_amd64.whl'),
 'six':('1.17.0','six-1.17.0-py2.py3-none-any.whl'),
 'msvc-runtime':('14.44.35112','msvc_runtime-14.44.35112-cp311-cp311-win_amd64.whl'),
}


def download(url,path):
    if path.exists() and path.stat().st_size>0: return path
    print('Downloading',path.name,flush=True)
    request=urllib.request.Request(url,headers={'User-Agent':'Signbridge-build/2.0'})
    with urllib.request.urlopen(request,timeout=120) as response, path.open('wb') as output: shutil.copyfileobj(response,output)
    return path


def wheel(name,version,filename):
    path=CACHE/filename
    if not path.exists():
        data=json.load(urllib.request.urlopen(f'https://pypi.org/pypi/{name}/{version}/json',timeout=30))
        item=next(item for item in data['urls'] if item['filename']==filename)
        download(item['url'],path)
    return path


def write_member(archive,name,target):
    target.parent.mkdir(parents=True,exist_ok=True); target.write_bytes(archive.read(name))


def extract_wheel(name,version,filename):
    path=wheel(name,version,filename); z=zipfile.ZipFile(path)
    for info in z.infolist():
        n=info.filename
        if info.is_dir() or '__pycache__' in n or n.endswith(('.pyc','.pyi','.h','.c','.lib','.a')): continue
        if name=='numpy' and '/tests/' in n: continue
        # NumPy 1.26.4 imports numpy.core._multiarray_tests from _add_newdocs at
        # startup. Keep all NumPy native extensions, including names ending in
        # _tests.pyd; excluding them can make NumPy fail on Windows.
        numpy_runtime_test=n.startswith('numpy/testing/') or n in {'numpy/_pytesttester.py','numpy/core/umath_tests.py','numpy/ma/testutils.py'} or (n.startswith('numpy/') and n.endswith('.pyd'))
        if 'test' in n.lower() and not n.startswith('comtypes/') and name!='pywin32' and not (name=='numpy' and numpy_runtime_test): continue
        keep=False
        if name=='numpy': keep=(n.startswith('numpy/') and (n.endswith(('.py','.pyd','.dll')) or n.startswith('numpy/core/include/'))) or n.startswith('numpy.libs/') and n.endswith('.dll')
        elif name=='opencv-python-headless': keep=n in {'cv2/__init__.py','cv2/config.py','cv2/config-3.py','cv2/load_config_py3.py','cv2/version.py','cv2/cv2.pyd','cv2/opencv_videoio_ffmpeg4100_64.dll'}
        elif name=='mediapipe': keep=(n.startswith('mediapipe/') and n.endswith('.py')) or n in {'mediapipe/python/_framework_bindings.cp311-win_amd64.pyd','mediapipe/python/opencv_world3410.dll','mediapipe/tasks/cc/metadata/python/_pywrap_metadata_version.cp311-win_amd64.pyd','mediapipe/tasks/python/metadata/flatbuffers_lib/_pywrap_flatbuffers.cp311-win_amd64.pyd','mediapipe/modules/hand_landmark/hand_landmark_tracking_cpu.binarypb','mediapipe/modules/face_detection/face_detection_short_range_cpu.binarypb'}
        elif name=='ai-edge-litert': keep=n in {'ai_edge_litert/__init__.py','ai_edge_litert/interpreter.py','ai_edge_litert/metrics_interface.py','ai_edge_litert/metrics_portable.py','ai_edge_litert/_pywrap_litert_interpreter_wrapper.pyd','ai_edge_litert/pywrap_litert_common.dll','ai_edge_litert/libLiteRt.dll'}
        elif name=='pywin32': keep=n in {'pythoncom.py','win32/lib/pywintypes.py','pywin32_system32/pythoncom311.dll','pywin32_system32/pywintypes311.dll','win32/_win32sysloader.pyd'}
        elif name=='msvc-runtime': keep=n.startswith('msvc_runtime-') and n.endswith('.dll') and '/Scripts/' not in n
        else: keep=not n.endswith(('.dist-info/RECORD','.dist-info/WHEEL')) and not n.startswith(('tests/','test/'))
        if not keep: continue
        target=SITE/n
        if name=='pywin32' and n=='win32/lib/pywintypes.py': target=SITE/'pywintypes.py'
        if name=='pywin32' and n=='win32/_win32sysloader.pyd': target=SITE/'_win32sysloader.pyd'
        if name=='msvc-runtime': target=OUT/Path(n).name
        if name=='pywin32' and n.startswith('pywin32_system32/'): target=SITE/Path(n).name
        write_member(z,n,target)
    for n in z.namelist():
        if 'license' in n.lower() and not n.endswith('/') and not n.lower().endswith('.xml'):
            target=OUT/'licenses'/name/Path(n).name
            write_member(z,n,target)
    z.close()


def python_runtime():
    archive=download('https://github.com/astral-sh/python-build-standalone/releases/download/20261211/cpython-3.11.18%2B20261211-x86_64-pc-windows-msvc-install_only_stripped.tar.gz',CACHE/'python-standalone-win.tar.gz')
    with tarfile.open(archive,'r:gz') as tar:
        for member in tar.getmembers():
            if not member.isfile(): continue
            name=member.name
            if not name.startswith('python/'): continue
            rel=name[len('python/'):]
            keep=rel in {'python.exe','pythonw.exe','python311.dll','python3.dll','vcruntime140.dll','vcruntime140_1.dll','LICENSE.txt'}
            if rel.startswith('DLLs/'):
                keep=rel.split('/')[-1] in {'_asyncio.pyd','_bz2.pyd','_ctypes.pyd','_decimal.pyd','_elementtree.pyd','_hashlib.pyd','_lzma.pyd','_multiprocessing.pyd','_overlapped.pyd','_queue.pyd','_socket.pyd','_sqlite3.pyd','_ssl.pyd','_tkinter.pyd','_uuid.pyd','_zoneinfo.pyd','libcrypto-3-x64.dll','libffi-8.dll','libssl-3-x64.dll','pyexpat.pyd','select.pyd','sqlite3.dll','tcl86t.dll','tk86t.dll','unicodedata.pyd','winsound.pyd','zlib1.dll'}
            if rel.startswith('Lib/') and not any(x in rel for x in ('site-packages/','__pycache__/','test/','tests/','idlelib/','ensurepip/','venv/','lib2to3/tests/')): keep=rel.endswith('.py')
            if rel.startswith(('tcl/tcl8.6/','tcl/tk8.6/')): keep=not any(x in rel for x in ('/demos/','/msgs/','/tzdata/'))
            if not keep: continue
            target=OUT/rel; target.parent.mkdir(parents=True,exist_ok=True)
            with tar.extractfile(member) as source, target.open('wb') as output: shutil.copyfileobj(source,output)
    (OUT/'python311._pth').write_text('.\n..\\app\nLib\nLib\\site-packages\nDLLs\n',encoding='utf-8')


def main():
    if OUT.exists(): shutil.rmtree(OUT)
    SITE.mkdir(parents=True,exist_ok=True)
    python_runtime()
    for name,(version,filename) in WHEELS.items(): extract_wheel(name,version,filename)
    for pattern in ('numpy/__config__.py','numpy/core/_add_newdocs.py','numpy/core/_multiarray_umath*.pyd','numpy/core/_multiarray_tests*.pyd','numpy.libs/*.dll'):
        if not list(SITE.glob(pattern)): raise RuntimeError(f'Missing required NumPy runtime file: {pattern}')
    # MediaPipe's top-level imports otherwise pull in matplotlib/JAX and unrelated models.
    (SITE/'mediapipe'/'__init__.py').write_text("from mediapipe.python import *\nimport mediapipe.tasks.python as tasks\n__version__ = '0.10.21'\n",encoding='utf-8')
    (SITE/'mediapipe'/'tasks'/'python'/'__init__.py').write_text("from . import components, core, vision\nBaseOptions = core.base_options.BaseOptions\n",encoding='utf-8')
    (SITE/'mediapipe'/'tasks'/'python'/'vision'/'__init__.py').write_text("from . import core, hand_landmarker, face_detector\nFaceDetector = face_detector.FaceDetector\nFaceDetectorOptions = face_detector.FaceDetectorOptions\nFaceDetectorResult = face_detector.FaceDetectorResult\nHandLandmarker = hand_landmarker.HandLandmarker\nHandLandmarkerOptions = hand_landmarker.HandLandmarkerOptions\nHandLandmarkerResult = hand_landmarker.HandLandmarkerResult\nHandLandmarksConnections = hand_landmarker.HandLandmarksConnections\nRunningMode = core.vision_task_running_mode.VisionTaskRunningMode\n",encoding='utf-8')
    (SITE/'mediapipe'/'python'/'solutions'/'__init__.py').write_text("from . import hands, hands_connections\n",encoding='utf-8')
    (SITE/'comtypes'/'gen').mkdir(parents=True,exist_ok=True)
    (SITE/'comtypes'/'gen'/'__init__.py').write_text('# Generated COM type libraries.\n',encoding='utf-8')
    (OUT/'runtime-manifest.json').write_text(json.dumps({'python':'3.11.18','platform':'win-amd64','packages':{k:v[0] for k,v in WHEELS.items()}},indent=2),encoding='utf-8')
    print('Python runtime prepared:',OUT)


if __name__=='__main__': main()
