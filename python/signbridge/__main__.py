import argparse
import json
import os
import platform
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import __version__
from .database import ApiError, Database
from .speech import Speech


class Engine:
    def __init__(self, db_path, model_dir):
        self.db=Database(db_path)
        self.model_dir=Path(model_dir)
        self.recognition=None
        self.speech=Speech()

    def _recognition(self):
        if self.recognition is None:
            try:
                from .recognition import Recognition
                self.recognition=Recognition(self.model_dir)
            except (ImportError, OSError, RuntimeError) as error:
                raise ApiError(f'Recognition is unavailable: {error}', 'RECOGNITION_UNAVAILABLE') from error
        return self.recognition

    def handle(self, method, params=None):
        params=params or {}
        if method=='health': return {'ok':True,'engine':'python','version':__version__,'python':platform.python_version(),'libraries':['OpenCV','MediaPipe','TensorFlow Lite','NumPy','SQLite','Pillow','pyttsx3','CustomTkinter']}
        if method=='progress.get': return self.db.progress_get()
        if method=='progress.save': return self.db.progress_save(params.get('data',{}))
        if method=='activity.record': return self.db.activity(params.get('day'))
        if method=='learning.search': return {'signs':self.db.signs(params.get('query',''),params.get('kind',''))}
        if method=='quiz.state': return self.db.quiz_state()
        if method=='quiz.start': return self.db.quiz_start(params.get('resume',True))
        if method=='quiz.answer': return self.db.quiz_answer(params.get('questionId'),params.get('option'),params.get('move',True))
        if method=='quiz.finish': return self.db.quiz_finish()
        if method=='quiz.history': return self.db.quiz_history()
        if method=='quiz.discard': return self.db.quiz_discard()
        if method=='speech.say': return self.speech.say(params.get('text',''),params.get('wait',False))
        if method=='camera.start': return self._recognition().start(params.get('index',0),params.get('settings',{}))
        if method=='camera.frame': return self._recognition().frame(params.get('settings',{}))
        if method=='camera.stop': return self.recognition.stop() if self.recognition else {'ok':True}
        if method=='recognition.analyze': return self._recognition().analyze_base64(params.get('image',''),params.get('category'))
        raise ApiError(f'Unknown method: {method}','UNKNOWN_METHOD')

    def close(self):
        if self.recognition: self.recognition.close()
        self.speech.close()


def stdio(engine):
    # Windows pipes default to the system ANSI code page unless explicitly set.
    # The renderer sends UTF-8 JSON and learning content includes emoji/Unicode.
    if hasattr(sys.stdin,'reconfigure'): sys.stdin.reconfigure(encoding='utf-8',errors='replace')
    if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8',errors='backslashreplace')
    if hasattr(sys.stderr,'reconfigure'): sys.stderr.reconfigure(encoding='utf-8',errors='backslashreplace')
    for line in sys.stdin:
        try:
            request=json.loads(line); method=request.get('method'); params=request.get('params') or {}; result=engine.handle(method,params); response={'id':request.get('id'),'result':result}
        except ApiError as error: response={'id':locals().get('request',{}).get('id'),'error':{'message':str(error),'code':error.code}}
        except Exception as error: response={'id':locals().get('request',{}).get('id'),'error':{'message':str(error),'code':'ENGINE_ERROR'}}; traceback.print_exc(file=sys.stderr)
        print(json.dumps(response,ensure_ascii=True,separators=(',',':')),flush=True)


def http(engine,port):
    class Handler(BaseHTTPRequestHandler):
        def _send(self,status,value):
            body=json.dumps(value,ensure_ascii=False).encode(); self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
        def do_POST(self):
            try:
                length=int(self.headers.get('Content-Length','0')); request=json.loads(self.rfile.read(length)); self._send(200,{'result':engine.handle(request.get('method'),request.get('params') or {})})
            except ApiError as error: self._send(400,{'error':{'message':str(error),'code':error.code}})
            except Exception as error: self._send(500,{'error':{'message':str(error),'code':'ENGINE_ERROR'}})
        def log_message(self,*args): pass
    ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()


def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--stdio',action='store_true'); parser.add_argument('--http',type=int); parser.add_argument('--db',default=str(Path.home()/'.signbridge'/'signbridge.sqlite3')); parser.add_argument('--models',default=str(Path(__file__).resolve().parents[2]/'public'/'models')); parser.add_argument('--diagnostics',action='store_true'); args=parser.parse_args()
    if args.diagnostics:
        from .desktop import diagnostics
        diagnostics(args.db,args.models); return
    engine=Engine(args.db,args.models)
    try:
        if args.http: http(engine,args.http)
        else: stdio(engine)
    finally: engine.close()


if __name__=='__main__': main()
