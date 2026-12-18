# Signbridge 2.0.5

## Included

- Charcoal and neon teal interface, with responsive desktop and mobile layouts.
- 72 learning signs: 26 alphabet letters, 10 numbers and 36 everyday ASL signs.
- Everyday recognition: Hello, Thank you, Yes, No, I love you, Please, Bye, Mom, Dad, Grandma, Grandpa, Aunt, Uncle, Happy, Mad, Sleep, Eat, Drink, Who, What, Where, Why, Listen, Say, Talk, Shh, See you later, I miss you, Good luck, Sorry, Help, Water, Good, Bad, More and Stop.
- Speakers in the library, sign details, practice, live translation and quiz. Automatic speech for detected signs is enabled by default; the setting can be turned off. Windows now creates a fresh native Speech synthesizer for each phrase to keep repeated clicks reliable; browser speech uses local English voices when available.
- No login/logout; progress, saved signs and quiz history stay on each device. Existing local data is migrated when possible.
- Offline PWA assets and the face model are bundled; face context improves everyday sign recognition.

## Validation

Five complete regression rounds passed: build; recognition fixtures and real videos; mirrored browser/Python parity; alphabet, numbers and the original six everyday signs; native speech queue and text normalization; SQLite progress and migration; stdio; recognition UI; quiz, search and progress UI; and browser/mobile speaker controls.

Everyday reference-video results: 310 of 345 sampled frames matched their sign (89.9%); all 36 signs were their own most frequent prediction, in both normal and mirrored input. These are reference-video frame-level results, not a guarantee of live webcam accuracy.

The Windows x64 portable artifact was inspected and extracted; its bundled Python engine was tested under Wine in a path with spaces and non-ASCII characters, with a conflicting external Python environment. All 36 everyday reference frames, ten numbers, alphabet A, fresh profiles, restart persistence, legacy migration and quiz completion/history passed. The Windows native speech API returned success under Wine; physical Windows hardware, a webcam and audible speaker output were not available for this validation.

## Running and testing

- Website: `npm install` then `npm run dev`.
- Python engine: `npm run python` (or `python -m signbridge --stdio`).
- Windows: `npm run build:win`.
- Tests: `node scripts/test-recognition.mjs`, `node scripts/test-recognition-all.mjs`, `python3 scripts/test-speech.py`, `node scripts/test-recognition-ui.mjs`, `node scripts/test-python-integration.mjs`, `node scripts/test-ui-speech.mjs`.

Recognition remains experimental and supports ASL, not full sentences or Indian Sign Language. Good lighting and keeping the face and signing hand visible improve everyday recognition. Windows SmartScreen may warn about the unsigned portable executable; only run builds you trust.
