import base64
import os
import queue
import subprocess
import sys
import threading

from .speech_text import speech_text


class Speech:
    def __init__(self):
        self.queue=queue.Queue()
        self.worker=threading.Thread(target=self._run,daemon=True,name='signbridge-speech')
        self.worker.start()

    def _run(self):
        engine=None
        first=True
        com=False
        if sys.platform=='win32':
            try:
                import pythoncom
                pythoncom.CoInitialize(); com=True
            except Exception: pass
        while True:
            item=self.queue.get()
            if item is None: break
            text,ready,wait=item
            try:
                if sys.platform=='win32':
                    # Use a fresh Windows Speech synthesizer process per utterance.
                    # The long-lived pyttsx3/SAPI COM event loop can report success
                    # after its first phrase while silently dropping later phrases
                    # in packaged Electron runs. Process isolation also resets SAPI
                    # state for every click and Speak() returns only after playback.
                    encoded=base64.b64encode(text.encode('utf-16le')).decode('ascii')
                    command="Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate=0; $s.Volume=100; $s.Speak([System.Text.Encoding]::Unicode.GetString([System.Convert]::FromBase64String('%s')));" % encoded
                    result=subprocess.run(['powershell.exe','-NoLogo','-NoProfile','-NonInteractive','-Command',command],capture_output=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),timeout=30)
                    if result.returncode: raise RuntimeError(result.stderr.decode(errors='replace').strip() or 'Windows speech is unavailable.')
                    first=False
                else:
                    if engine is None:
                        import pyttsx3
                        engine=pyttsx3.init()
                        engine.setProperty('rate',165)
                        engine.setProperty('volume',1.0)
                    engine.say(text)
                    if not wait and not first:
                        ready['ok']=True; ready['event'].set()
                    engine.runAndWait()
                    first=False
                if not ready['event'].is_set():
                    ready['ok']=True; ready['event'].set()
            except Exception as error:
                if not ready['event'].is_set():
                    ready['ok']=False; ready['error']=str(error); ready['event'].set()
                print(f'Speech unavailable: {error}',file=sys.stderr,flush=True)
                engine=None
            finally:
                self.queue.task_done()
        if engine:
            try: engine.stop()
            except Exception: pass
        if com:
            try: pythoncom.CoUninitialize()
            except Exception: pass

    def say(self,text,wait=False):
        text=speech_text(text)
        if not text: return {'ok':False,'error':'No text to speak.'}
        ready={'event':threading.Event(),'ok':False,'error':''}
        self.queue.put((text[:1000],ready,wait))
        if not ready['event'].wait(12): return {'ok':False,'error':'Speech is taking too long to initialize. Please try again.'}
        if not ready['ok']: return {'ok':False,'error':ready['error'] or 'No speech engine is available.'}
        return {'ok':True,'engine':'native','text':text}

    def close(self): self.queue.put(None)
