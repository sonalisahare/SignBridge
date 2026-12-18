import json
import random
import re
import sqlite3
import threading
from pathlib import Path


class ApiError(Exception):
    def __init__(self, message, code='INVALID_REQUEST'):
        super().__init__(message)
        self.code = code


class Database:
    def __init__(self, path, content_path=None):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.local = threading.local()
        self.content_path = Path(content_path) if content_path else Path(__file__).with_name('content.json')
        self._setup()

    def connection(self):
        if not hasattr(self.local, 'connection'):
            self.local.connection = sqlite3.connect(self.path, timeout=15)
            self.local.connection.row_factory = sqlite3.Row
            self.local.connection.execute('PRAGMA foreign_keys=ON')
            self.local.connection.execute('PRAGMA journal_mode=WAL')
        return self.local.connection

    def _setup(self):
        db = self.connection()
        db.executescript('''
        CREATE TABLE IF NOT EXISTS device_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS device_progress (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS device_activity (day TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS device_quiz_draft (id INTEGER PRIMARY KEY CHECK(id=1), question_ids TEXT NOT NULL, answers TEXT NOT NULL, current INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS device_quiz_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, score INTEGER NOT NULL, total INTEGER NOT NULL, answers TEXT NOT NULL, completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS device_quiz_archive (id INTEGER PRIMARY KEY AUTOINCREMENT, question_ids TEXT NOT NULL, answers TEXT NOT NULL, current INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS signs (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, tip TEXT NOT NULL, kind TEXT NOT NULL, image TEXT, video TEXT, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS quiz_questions (id TEXT PRIMARY KEY, prompt TEXT NOT NULL, options TEXT NOT NULL, answer INTEGER NOT NULL, explanation TEXT NOT NULL, category TEXT NOT NULL, image TEXT);
        ''')
        self._migrate_legacy(db)
        if self.content_path.exists():
            content = json.loads(self.content_path.read_text(encoding='utf-8'))
            with db:
                for sign in content.get('signs', []):
                    db.execute('INSERT OR REPLACE INTO signs(id,title,description,tip,kind,image,video,data) VALUES(?,?,?,?,?,?,?,?)', (sign['letter'], sign['title'], sign['description'], sign.get('tip',''), sign.get('kind','alphabet'), sign.get('image'), sign.get('video'), json.dumps(sign)))
                for question in content.get('questions', []):
                    db.execute('INSERT OR REPLACE INTO quiz_questions(id,prompt,options,answer,explanation,category,image) VALUES(?,?,?,?,?,?,?)', (question['id'], question['prompt'], json.dumps(question['options']), question['answer'], question['explanation'], question.get('category','ASL'), question.get('image')))

    @staticmethod
    def _merge_list(values):
        output = []
        for value in values:
            if not isinstance(value, list):
                continue
            for item in value:
                if not any(item == previous for previous in output):
                    output.append(item)
        return output

    def _migrate_legacy(self, db):
        if db.execute("SELECT 1 FROM device_meta WHERE key='legacy_migrated'").fetchone():
            return
        tables = {row['name'] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        legacy = {'users','sessions','progress','quiz_drafts','quiz_attempts','activity'}
        if not tables.intersection(legacy):
            with db:
                db.execute("INSERT OR IGNORE INTO device_meta(key,value) VALUES('legacy_migrated','1')")
            return
        # Copy first; dropping the old schema and setting the marker are part of
        # the same transaction so an interrupted upgrade can safely retry.
        with db:
            db.execute('BEGIN IMMEDIATE')
            if 'progress' in tables:
                rows = db.execute('SELECT key,value,updated_at FROM progress ORDER BY updated_at ASC, user_id ASC').fetchall()
                grouped = {}
                for row in rows:
                    try:
                        value = json.loads(row['value'])
                    except (TypeError, ValueError):
                        continue
                    grouped.setdefault(row['key'], []).append((value, row['updated_at']))
                for key, entries in grouped.items():
                    if key not in {'saved','learned','practiced','sessions','activityDays','settings'}:
                        continue
                    values = [value for value, _ in entries]
                    if key == 'sessions':
                        merged = self._merge_list(values)
                        merged.sort(key=lambda value: str(value.get('date','')) if isinstance(value,dict) else '', reverse=True)
                        value = merged[:30]
                    elif key in {'saved','learned','practiced','activityDays'}:
                        value = self._merge_list(values)
                    else:
                        value = {}
                        for setting in values:
                            if isinstance(setting, dict):
                                value.update(setting)
                    db.execute('INSERT INTO device_progress(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at', (key,json.dumps(value),entries[-1][1]))
            if 'activity' in tables:
                db.execute('INSERT INTO device_activity(day,count) SELECT day,SUM(count) FROM activity GROUP BY day ON CONFLICT(day) DO UPDATE SET count=device_activity.count+excluded.count')
            if 'quiz_drafts' in tables:
                session_rank = 'COALESCE((SELECT MAX(expires_at) FROM sessions WHERE sessions.user_id=d.user_id),0)' if 'sessions' in tables else '0'
                drafts = db.execute(f'SELECT d.question_ids,d.answers,d.current,d.updated_at FROM quiz_drafts d ORDER BY {session_rank} DESC,d.updated_at DESC,d.user_id DESC').fetchall()
                for index, row in enumerate(drafts):
                    if index == 0:
                        db.execute('INSERT OR IGNORE INTO device_quiz_draft(id,question_ids,answers,current,updated_at) VALUES(1,?,?,?,?)', (row['question_ids'],row['answers'],row['current'],row['updated_at']))
                        if db.execute('SELECT changes()').fetchone()[0] == 0:
                            db.execute('INSERT INTO device_quiz_archive(question_ids,answers,current,updated_at) VALUES(?,?,?,?)', (row['question_ids'],row['answers'],row['current'],row['updated_at']))
                    else:
                        db.execute('INSERT INTO device_quiz_archive(question_ids,answers,current,updated_at) VALUES(?,?,?,?)', (row['question_ids'],row['answers'],row['current'],row['updated_at']))
            if 'quiz_attempts' in tables:
                db.execute('INSERT OR IGNORE INTO device_quiz_attempts(id,score,total,answers,completed_at) SELECT id,score,total,answers,completed_at FROM quiz_attempts')
            # Remove child tables before their parent. No account identifiers,
            # passwords or tokens are retained in the device-only schema.
            for table in ('sessions','progress','quiz_drafts','quiz_attempts','activity','users'):
                if table in tables:
                    db.execute(f'DROP TABLE {table}')
            db.execute("INSERT OR IGNORE INTO device_meta(key,value) VALUES('legacy_migrated','1')")

    def progress_get(self):
        rows = self.connection().execute('SELECT key,value FROM device_progress').fetchall()
        result = {row['key']: json.loads(row['value']) for row in rows}
        activity = [row['day'] for row in self.connection().execute('SELECT day FROM device_activity ORDER BY day')]
        if activity:
            result['activityDays'] = self._merge_list([result.get('activityDays', []), activity])
        return result

    def progress_save(self, data):
        if not isinstance(data, dict):
            raise ApiError('Progress must be an object.')
        allowed = {'saved','learned','practiced','sessions','activityDays','settings'}
        db = self.connection()
        with db:
            for key, value in data.items():
                if key in allowed:
                    db.execute('INSERT INTO device_progress(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP', (key,json.dumps(value)))
                    if key == 'activityDays' and isinstance(value,list):
                        for day in value:
                            if isinstance(day,str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',day):
                                db.execute('INSERT OR IGNORE INTO device_activity(day,count) VALUES(?,1)', (day,))
        return {'ok': True}

    def activity(self, day):
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',str(day)):
            raise ApiError('Invalid activity date.')
        db = self.connection()
        with db:
            db.execute('INSERT INTO device_activity(day,count) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1', (day,))
        return {'ok': True}

    def signs(self, query='', kind=''):
        sql='SELECT data FROM signs WHERE 1=1'; args=[]
        if kind: sql+=' AND kind=?'; args.append(kind)
        if query:
            sql+=' AND (lower(title) LIKE ? OR lower(description) LIKE ? OR lower(id) LIKE ?)'; term=f'%{query.lower()}%'; args.extend([term,term,term])
        sql+=' ORDER BY CASE kind WHEN "alphabet" THEN 0 WHEN "number" THEN 1 ELSE 2 END, id'
        return [json.loads(row['data']) for row in self.connection().execute(sql,args)]

    def _question(self, question_id, reveal=False):
        row = self.connection().execute('SELECT * FROM quiz_questions WHERE id=?',(question_id,)).fetchone()
        if not row: raise ApiError('Question not found.')
        value={'id':row['id'],'prompt':row['prompt'],'options':json.loads(row['options']),'category':row['category'],'image':row['image']}
        if reveal: value.update(answer=row['answer'],explanation=row['explanation'])
        return value

    def quiz_state(self):
        row = self.connection().execute('SELECT * FROM device_quiz_draft WHERE id=1').fetchone()
        if not row: return None
        ids=json.loads(row['question_ids']); answers=json.loads(row['answers']); current=min(row['current'],len(ids)-1)
        return {'questionIds':ids,'answers':answers,'current':current,'total':len(ids),'question':self._question(ids[current]),'updatedAt':row['updated_at']}

    def quiz_start(self, resume=True):
        if resume:
            existing=self.quiz_state()
            if existing: return existing
        ids=[row['id'] for row in self.connection().execute('SELECT id FROM quiz_questions').fetchall()]
        if len(ids)<5: raise ApiError('Quiz content is unavailable.')
        random.shuffle(ids); ids=ids[:10]
        db = self.connection()
        with db:
            db.execute('INSERT INTO device_quiz_draft(id,question_ids,answers,current) VALUES(1,?,?,0) ON CONFLICT(id) DO UPDATE SET question_ids=excluded.question_ids,answers=excluded.answers,current=0,updated_at=CURRENT_TIMESTAMP', (json.dumps(ids),json.dumps({})))
        return self.quiz_state()

    def quiz_answer(self, question_id, option, move=True):
        state=self.quiz_state()
        if not state or question_id not in state['questionIds']: raise ApiError('No active quiz question.')
        if not isinstance(option,int) or option<0 or option>=4: raise ApiError('Choose one of the four answers.')
        state['answers'][question_id]=option
        index=state['questionIds'].index(question_id)
        current=min(index+1,state['total']-1) if move else index
        db = self.connection()
        with db:
            db.execute('UPDATE device_quiz_draft SET answers=?,current=?,updated_at=CURRENT_TIMESTAMP WHERE id=1', (json.dumps(state['answers']),current))
        return self.quiz_state()

    def quiz_finish(self):
        state=self.quiz_state()
        if not state: raise ApiError('No quiz draft is available.')
        if len(state['answers'])!=state['total']: raise ApiError('Answer every question before finishing.')
        results=[]
        for qid in state['questionIds']:
            q=self._question(qid,True); chosen=state['answers'][qid]; results.append({'id':qid,'prompt':q['prompt'],'chosen':chosen,'answer':q['answer'],'correct':chosen==q['answer'],'explanation':q['explanation']})
        score=sum(r['correct'] for r in results)
        db = self.connection()
        with db:
            db.execute('INSERT INTO device_quiz_attempts(score,total,answers) VALUES(?,?,?)', (score,state['total'],json.dumps(results)))
            db.execute('DELETE FROM device_quiz_draft WHERE id=1')
        return {'score':score,'total':state['total'],'results':results}

    def quiz_history(self):
        rows=self.connection().execute('SELECT id,score,total,completed_at FROM device_quiz_attempts ORDER BY id DESC LIMIT 20').fetchall()
        return [dict(row) for row in rows]

    def quiz_discard(self):
        db = self.connection()
        with db:
            db.execute('DELETE FROM device_quiz_draft WHERE id=1')
        return {'ok':True}
