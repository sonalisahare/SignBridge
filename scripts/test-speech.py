"""Native speech worker and text normalization; fake engine makes CI audio-independent."""
import sys
import threading
import time
import types
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; sys.path.insert(0,str(ROOT/'python'))
from signbridge.speech import Speech
from signbridge.speech_text import speech_text

expected={'A':'A','Letter A':'A','Number 6':'six','6':'six','0':'zero','hello':'Hello','thank-you':'Thank you','i-miss-you':'I miss you','shh':'shush','123':'one two three','6 Thank you':'six Thank you'}
for value,output in expected.items(): assert speech_text(value)==output,(value,speech_text(value))
class FakeEngine:
    def __init__(self): self.said=[]; self.played=[]; self.properties={}; self.started=threading.Event()
    def setProperty(self,key,value): self.properties[key]=value
    def say(self,text): self.said.append(text)
    def runAndWait(self): self.started.set(); self.played.extend(self.said[len(self.played):]); time.sleep(.05)
    def stop(self): pass
engine=FakeEngine(); fake=types.ModuleType('pyttsx3'); fake.init=lambda:engine; sys.modules['pyttsx3']=fake
speech=Speech(); assert speech.say('')=={'ok':False,'error':'No text to speak.'}
for value in expected:
    result=speech.say(value,wait=True); assert result['ok'] and result['text']==expected[value],result
assert speech.say('Hello',wait=False)['ok']; speech.queue.join(); speech.close(); speech.worker.join(timeout=3)
assert engine.said==list(expected.values())+['Hello']; assert engine.played==engine.said
assert engine.properties=={'rate':165,'volume':1.0}
print('PASS: native speech queue, synchronous and asynchronous calls, alphabet/numbers/everyday normalization, playback completion and shutdown')
