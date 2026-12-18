"""Device-only progress, legacy migration and isolated Python startup regressions."""
import builtins
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'python'))


def main():
    original = builtins.__import__
    def without_recognition(name, *args, **kwargs):
        if name in {'cv2', 'numpy', 'recognition', 'signbridge.recognition'}:
            raise ImportError('Simulated missing optional recognition dependency')
        return original(name, *args, **kwargs)

    for name in ('numpy', 'cv2', 'signbridge.recognition'):
        sys.modules.pop(name, None)
    builtins.__import__ = without_recognition
    try:
        from signbridge.__main__ import Engine
        from signbridge.database import ApiError
        with tempfile.TemporaryDirectory() as directory:
            engine = Engine(Path(directory) / 'test.sqlite3', ROOT / 'public' / 'models')
            try:
                assert engine.handle('health')['ok'] is True
                assert not any(name in sys.modules for name in ('numpy', 'cv2', 'signbridge.recognition'))
                assert engine.handle('learning.search', {'query':'hello'})['signs'][0]['letter'] == 'hello'
                assert engine.handle('progress.get') == {}
                engine.handle('progress.save', {'data':{'learned':['A','6']}})
                assert engine.handle('progress.get')['learned'] == ['A','6']
                assert engine.handle('quiz.start')['total'] == 10
                for method in ('auth.register','auth.login','auth.session','auth.logout'):
                    try: engine.handle(method)
                    except ApiError as error: assert error.code == 'UNKNOWN_METHOD'
                    else: raise AssertionError(f'{method} should not exist')
                try:
                    engine.handle('recognition.analyze', {'image':''})
                except ApiError as error:
                    assert error.code == 'RECOGNITION_UNAVAILABLE'
                else:
                    raise AssertionError('Recognition should report the missing optional dependency')
                assert engine.handle('progress.get')['learned'] == ['A','6']
            finally:
                engine.close()
    finally:
        builtins.__import__ = original
    print('PASS: no-token progress/quiz/search and health work without NumPy/OpenCV; recognition failures are isolated')


def test_stdio_ascii_encoding():
    with tempfile.TemporaryDirectory() as directory:
        env = dict(os.environ, PYTHONPATH=str(ROOT/'python'), PYTHONIOENCODING='ascii', PYTHONDONTWRITEBYTECODE='1')
        command = [sys.executable,'-B','-u','-m','signbridge','--stdio','--db',str(Path(directory)/'stdio.sqlite3'),'--models',str(ROOT/'public'/'models')]
        process = subprocess.Popen(command,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf-8')
        def request(identifier, method, params):
            process.stdin.write(json.dumps({'id':identifier,'method':method,'params':params},ensure_ascii=False)+'\n')
            process.stdin.flush()
            line = process.stdout.readline()
            assert line, process.stderr.read()
            return json.loads(line)
        try:
            assert request(1,'progress.save',{'data':{'saved':['👋','प्रिया']}})['result']['ok'] is True
            assert request(2,'progress.get',{})['result']['saved'] == ['👋','प्रिया']
            search = request(3,'learning.search',{'query':'hello'})
            assert search['result']['signs'][0]['letter'] == 'hello'
            assert any(ord(character)>127 for character in json.dumps(search,ensure_ascii=False))
            assert request(4,'health',{})['result']['version'] == '2.0.5'
        finally:
            process.stdin.close(); process.wait(timeout=15)
            process.stderr.close(); process.stdout.close()
        assert process.returncode == 0
    print('PASS: stdio preserves Unicode and device progress even when the parent requests ASCII encoding')


def test_fresh_devices():
    from signbridge.database import Database
    with tempfile.TemporaryDirectory() as directory:
        first = Path(directory) / 'first-device' / 'signbridge.sqlite3'
        second = Path(directory) / 'second-device' / 'signbridge.sqlite3'
        db1 = Database(first)
        db1.progress_save({'learned':['A','6'],'saved':['hello']})
        db1.activity('2026-12-15')
        draft = db1.quiz_start(); db1.quiz_answer(draft['question']['id'],0,False)
        db2 = Database(second)
        assert db2.progress_get() == {} and db2.quiz_state() is None and db2.quiz_history() == []
        db2.progress_save({'learned':['B']})
        assert db2.progress_get()['learned'] == ['B']
        assert Database(first).progress_get()['learned'] == ['A','6']
        assert Database(first).quiz_state()['answers'] == {draft['question']['id']:0}
        assert Database(first).progress_get()['activityDays'] == ['2026-12-15']
        for question_id in draft['questionIds']:
            db1.quiz_answer(question_id,0,False)
        assert db1.quiz_finish()['total']==10
        assert len(Database(first).quiz_history())==1 and Database(second).quiz_history()==[]
        assert Database(second).progress_get()['learned'] == ['B']
    print('PASS: two fresh device databases, separate progress/quiz and restart persistence')


def test_legacy_migration():
    from signbridge.database import Database
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'legacy.sqlite3'
        connection = sqlite3.connect(path)
        connection.executescript('''
          CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
          CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
          CREATE TABLE progress (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,key));
          CREATE TABLE quiz_drafts (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, question_ids TEXT NOT NULL, answers TEXT NOT NULL, current INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
          CREATE TABLE quiz_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, score INTEGER NOT NULL, total INTEGER NOT NULL, answers TEXT NOT NULL, completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
          CREATE TABLE activity (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(user_id,day));
        ''')
        connection.executemany('INSERT INTO users(id,name,phone,email,password_hash,salt) VALUES(?,?,?,?,?,?)', [(1,'Legacy One','111','one@example.com','private-hash','private-salt'),(2,'Legacy Two','222','two@example.com','private-hash','private-salt')])
        connection.executemany('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)', [('old-token',1,100),('latest-token',2,200)])
        ids=['q-a','q-b','q-c','q-l','q-y','q-j','q-z','q-hello','q-thank','q-yes']
        other=['q-n1','q-n3','q-n5','q-n6','q-no','q-love','q-a','q-b','q-c','q-l']
        for user, key, value, date in [(1,'saved',['A','hello'],'2026-01-01'),(2,'saved',['hello','6'],'2026-01-02'),(1,'learned',['A'],'2026-01-01'),(2,'learned',['B','6'],'2026-01-02'),(1,'practiced',['A'],'2026-01-01'),(2,'practiced',['B'],'2026-01-02'),(1,'sessions',[{'date':'2026-01-01T10:00:00Z','letters':3}],'2026-01-01'),(2,'sessions',[{'date':'2026-01-02T10:00:00Z','letters':4},{'date':'2026-01-01T10:00:00Z','letters':3}],'2026-01-02'),(1,'activityDays',['2026-01-01'],'2026-01-01'),(2,'settings',{'mirror':False,'confidence':85},'2026-01-02'),(1,'settings',{'sound':True},'2026-01-01')]:
            connection.execute('INSERT INTO progress(user_id,key,value,updated_at) VALUES(?,?,?,?)',(user,key,json.dumps(value),date))
        connection.executemany('INSERT INTO activity(user_id,day,count) VALUES(?,?,?)', [(1,'2026-01-01',2),(2,'2026-01-01',3),(2,'2026-01-03',1)])
        connection.executemany('INSERT INTO quiz_drafts(user_id,question_ids,answers,current,updated_at) VALUES(?,?,?,?,?)', [(1,json.dumps(other),json.dumps({'q-n1':0}),1,'2026-02-02'),(2,json.dumps(ids),json.dumps({'q-a':0}),1,'2026-02-01')])
        connection.executemany('INSERT INTO quiz_attempts(id,user_id,score,total,answers,completed_at) VALUES(?,?,?,?,?,?)', [(7,1,8,10,'[]','2026-01-01'),(9,2,9,10,'[]','2026-01-02')])
        connection.commit(); connection.close()
        db=Database(path)
        progress=db.progress_get()
        assert progress['saved']==['A','hello','6'] and progress['learned']==['A','B','6'] and progress['practiced']==['A','B'],progress
        assert progress['settings']=={'sound':True,'mirror':False,'confidence':85}
        assert progress['activityDays']==['2026-01-01','2026-01-03']
        assert [s['letters'] for s in progress['sessions']]==[4,3]
        assert db.connection().execute("SELECT count FROM device_activity WHERE day='2026-01-01'").fetchone()[0]==5
        assert db.quiz_state()['questionIds']==ids and db.quiz_state()['answers']=={'q-a':0} and db.quiz_state()['current']==1
        assert db.connection().execute('SELECT question_ids FROM device_quiz_archive').fetchone()[0]==json.dumps(other)
        assert [row['id'] for row in db.quiz_history()]==[9,7]
        tables={row[0] for row in db.connection().execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert not tables.intersection({'users','sessions','progress','quiz_drafts','quiz_attempts','activity'})
        db.connection().close()
        again=Database(path)
        assert again.quiz_state()['questionIds']==ids and len(again.quiz_history())==2
        assert again.connection().execute('SELECT COUNT(*) FROM device_quiz_archive').fetchone()[0]==1
        again.connection().close()
    print('PASS: old local profiles migrate atomically, progress merges, latest active draft resumes, other drafts/history survive and credentials are removed')


if __name__ == '__main__':
    main()
    test_stdio_ascii_encoding()
    test_fresh_devices()
    test_legacy_migration()
