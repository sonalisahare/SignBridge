"""Shared normalization for speech from either the renderer or an API caller."""
import json
import re
from pathlib import Path

DIGITS=('zero','one','two','three','four','five','six','seven','eight','nine')
try:
    _content=json.loads(Path(__file__).with_name('content.json').read_text(encoding='utf-8'))
    _signs=[item for item in _content.get('signs',[]) if item.get('kind')=='everyday']
except (OSError,ValueError):
    _signs=[]
ALIASES={item['letter'].lower():item.get('speech') or item['title'] for item in _signs}
ALIASES.update({item['title'].lower():item.get('speech') or item['title'] for item in _signs})
ALIASES.update({str(index):word for index,word in enumerate(DIGITS)})
ALIASES.update({f'number {index}':word for index,word in enumerate(DIGITS)})
ALIASES.update({f'letter {letter.lower()}':letter for letter in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'})
ALIASES.update({letter.lower():letter for letter in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'})
ALIASES.update({'thankyou':'Thank you','i love you':'I love you','see you later':'See you later','i miss you':'I miss you','good luck':'Good luck'})


def speech_text(value):
    if value is None: return ''
    text=re.sub(r'\s+',' ',str(value).strip())
    if not text: return ''
    if text.lower() in ALIASES: return ALIASES[text.lower()]
    if re.fullmatch(r'\d+',text): return ' '.join(DIGITS[int(digit)] for digit in text)
    for sign in _signs:
        if '-' in sign['letter']:
            text=re.sub(r'\b'+sign['letter'].replace('-','[- ]')+r'\b',sign.get('speech') or sign['title'],text,flags=re.I)
    return re.sub(r'\b\d+\b',lambda match:' '.join(DIGITS[int(digit)] for digit in match.group()),text)
