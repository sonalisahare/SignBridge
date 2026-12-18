import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownToLine, ArrowLeft, ArrowRight, Bell, BookOpen, Camera, CameraOff, ChartNoAxesCombined, Check, CheckCheck, ChevronDown, ChevronRight, CircleHelp, Copy, Expand, Flame, Hand, Image as ImageIcon, Info, Languages, Lightbulb, LoaderCircle, LockKeyhole, Maximize2, Menu, Play, RotateCcw, Search, Settings2, ShieldCheck, Sparkles, Target, Trash2, Video, Volume2, VolumeX, X, Bookmark, Zap, CircleCheck, Heart, ExternalLink, Pause, Keyboard, ScanLine, Smartphone, Monitor, WifiOff, Wifi, Share2 } from 'lucide-react';
import { alphabet, everyday, numbers, defaultSettings } from './data';
import Quiz from './quiz';
import { python, isDesktop } from './pythonBridge';
import { speak, primeSpeech } from './speech';
import './styles.css';
import { registerPWA, subscribePWA, listenForInstall, getInstallPrompt, promptInstall, prepareOffline, isInstalled } from './pwa';

const icons = { translator: Video, learn: BookOpen, practice: Target, quiz: CircleHelp, progress: ChartNoAxesCombined };
const pageNames = { translator: 'Live translator', learn: 'Learn signs', practice: 'Practice', quiz: 'Quiz', progress: 'My progress' };
const demoPoints = [[333,300],[293,276],[271,234],[290,203],[316,199],[294,168],[290,116],[292,84],[295,57],[323,164],[321,106],[321,70],[322,42],[348,171],[349,118],[348,85],[347,57],[375,189],[375,147],[372,119],[369,95]];
const connections = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

function stored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) { const parsed = JSON.parse(value) ?? fallback; if (key === 'signbridge-settings' && parsed && !parsed.speechVersion) return { ...parsed, sound: true, speechVersion: '2.0.5' }; return parsed; }
    const legacyKey = key.replace(/^signbridge-/, 'signly-');
    if (legacyKey !== key) {
      const legacy = localStorage.getItem(legacyKey);
      if (legacy !== null) { localStorage.setItem(key, legacy); localStorage.removeItem(legacyKey); const parsed = JSON.parse(legacy) ?? fallback; if (key === 'signbridge-settings' && parsed && !parsed.speechVersion) return { ...parsed, sound: true, speechVersion: '2.0.5' }; return parsed; }
    }
    return fallback;
  } catch { return fallback; }
}
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

function Logo({ small = false }) {
  return <div className={`brand ${small ? 'small' : ''}`}><span className="brand-mark"><Hand size={25} strokeWidth={2.1} /></span><span>Signbridge<span className="brand-dot" aria-hidden="true"></span></span></div>;
}

function App() {
  const [page, setPage] = useState(() => { const view = new URLSearchParams(window.location.search).get('view'); return ['translator','learn','practice','quiz','progress'].includes(view) ? view : 'translator'; });
  const [mobileNav, setMobileNav] = useState(false);
  const [modal, setModal] = useState(null);
  const [selectedSign, setSelectedSign] = useState(null);
  const [signMedia, setSignMedia] = useState('photo');
  const [libraryTab, setLibraryTab] = useState('alphabet');
  const [recognitionCategory, setRecognitionCategory] = useState('alphabet');
  const [search, setSearch] = useState('');
  const [mediaFilter, setMediaFilter] = useState('all');
  const [saved, setSaved] = useState(() => stored('signbridge-saved', []));
  const [learned, setLearned] = useState(() => stored('signbridge-learned', []));
  const [practiced, setPracticed] = useState(() => stored('signbridge-practiced', []));
  const [sessions, setSessions] = useState(() => stored('signbridge-sessions', []));
  const [activityDays, setActivityDays] = useState(() => stored('signbridge-activity', []));
  const [settings, setSettings] = useState(() => ({ ...defaultSettings, ...stored('signbridge-settings', {}) }));
  const [camera, setCamera] = useState('off');
  const [cameraError, setCameraError] = useState('');
  const [handCount, setHandCount] = useState(0);
  const [detected, setDetected] = useState(null);
  const [confidence, setConfidence] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [toast, setToast] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [practiceCategory, setPracticeCategory] = useState('alphabet');
  const [demo, setDemo] = useState(false);
  const [fps, setFps] = useState(0);
  const [helpTab, setHelpTab] = useState('guide');
  const [installAvailable, setInstallAvailable] = useState(false);
  const [installed, setInstalled] = useState(isInstalled);
  const [offlineReady, setOfflineReady] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState({ done: 0, total: 0 });
  const [offlineSupported, setOfflineSupported] = useState(window.signbridgeDesktop?.isDesktop === true || 'serviceWorker' in navigator);
  const [online, setOnline] = useState(navigator.onLine);
  const [syncVersion,setSyncVersion] = useState(0);
  const [pythonFrame, setPythonFrame] = useState('');
  const [remoteSigns, setRemoteSigns] = useState(null);
  const [installPlatform, setInstallPlatform] = useState(() => /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'desktop');
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const rafRef = useRef(null);
  const lastFrame = useRef(0);
  const lastTyped = useRef('');
  const lastOutputWord = useRef(false);
  const recognitionCategoryRef = useRef('alphabet');
  const candidateRef = useRef({ letter: '', time: 0, frames: [] });
  const motionRef = useRef([]);
  const wordMotionRef = useRef([]);
  const demoTimer = useRef(null);
  const settingsRef = useRef(settings);
  const toastTimer = useRef(null);
  const pageRef = useRef(page);
  const practiceRef = useRef(practiceIndex);
  const practiceCategoryRef = useRef(practiceCategory);
  const faceDetectorRef = useRef(null);
  const faceFrameRef = useRef(null);
  const lastFaceRef = useRef(null);
  const sessionCount = useRef(0);
  const pythonCamera = useRef(false);
  const pythonPoll = useRef(null);
  const syncReady = useRef(false);
  const progressRetry = useRef(null);
  const browserClassifier = useRef(null);
  const legacy = useRef(null);
  if (!legacy.current) legacy.current = { saved:stored('signbridge-saved',[]), learned:stored('signbridge-learned',[]), practiced:stored('signbridge-practiced',[]), sessions:stored('signbridge-sessions',[]), activityDays:stored('signbridge-activity',[]), settings:{...defaultSettings,...stored('signbridge-settings',{})} };
  const practiceSigns = practiceCategory === 'everyday' ? everyday : practiceCategory === 'numbers' ? numbers : alphabet;
  const practiceSign = practiceSigns[practiceIndex % practiceSigns.length];
  const progressRef = useRef(null);
  progressRef.current = { saved, learned, practiced, sessions, activityDays, settings };

  useEffect(() => { settingsRef.current = settings; if(!isDesktop()) save('signbridge-settings', settings); }, [settings]);
  useEffect(() => { if(!isDesktop()) save('signbridge-saved', saved); }, [saved]);
  useEffect(() => { if(!isDesktop()) save('signbridge-learned', learned); }, [learned]);
  useEffect(() => { if(!isDesktop()) save('signbridge-practiced', practiced); }, [practiced]);
  useEffect(() => { if(!isDesktop()) save('signbridge-sessions', sessions); }, [sessions]);
  useEffect(() => { if(!isDesktop()) save('signbridge-activity', activityDays); }, [activityDays]);
  useEffect(() => { if (page !== 'translator' && page !== 'practice') { stopCamera(); setDemo(false); clearInterval(demoTimer.current); } }, [page]);
  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => { try { localStorage.removeItem('signbridge-session'); } catch {} if (isDesktop()) loadDeviceProgress(); }, []);
  useEffect(() => { if (!isDesktop() || !syncReady.current) return; python('progress.save', { data: { saved, learned, practiced, sessions, activityDays, settings } }).catch(() => {}); }, [syncVersion,saved,learned,practiced,sessions,activityDays,settings]);
  useEffect(() => { setRemoteSigns(null); if (!search || libraryTab === 'saved') return; const kind=libraryTab==='everyday'?'everyday':libraryTab==='numbers'?'number':search.trim().length===1 && /^[a-z]$/i.test(search.trim())?'alphabet':''; const timer=setTimeout(()=>python('learning.search',{query:search,kind}).then(data=>setRemoteSigns(data.signs)).catch(()=>setRemoteSigns(null)),180); return ()=>clearTimeout(timer); }, [search,libraryTab]);
  useEffect(() => { practiceRef.current = practiceIndex; }, [practiceIndex]);
  useEffect(() => { practiceCategoryRef.current = practiceCategory; if (page === 'practice') { recognitionCategoryRef.current = practiceCategory; setRecognitionCategory(practiceCategory); setLibraryTab(practiceCategory); } }, [practiceCategory,page]);
  useEffect(() => () => { stopCamera(); clearInterval(demoTimer.current); clearTimeout(progressRetry.current); }, []);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') { setModal(null); setExpanded(false); setLanguageOpen(false); setNotificationOpen(false); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  const notify = useCallback((message) => { setToast(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3500); }, []);

  useEffect(() => {
    const unsubscribe = subscribePWA(data => {
      if (data.type === 'INSTALL_AVAILABLE') setInstallAvailable(true);
      if (data.type === 'APP_INSTALLED') { setInstalled(true); setInstallAvailable(false); notify('Signbridge is installed. You’re all set!'); }
      if (data.type === 'OFFLINE_PROGRESS') setOfflineProgress({ done: data.done, total: data.total });
      if (data.type === 'OFFLINE_READY') setOfflineReady(data.failed === 0);
      if (data.supported === false) setOfflineSupported(false);
    });
    const removeInstallListener = listenForInstall();
    registerPWA();
    const onOnline = () => setOnline(true), onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline); window.addEventListener('offline', onOffline);
    return () => { unsubscribe(); removeInstallListener(); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, [notify]);

  const loadDeviceProgress = async () => {
    try {
      const data = await python('progress.get');
      const current = progressRef.current, old = legacy.current;
      const migrated = stored('signbridge-progress-migrated', false);
      const includeLegacy = !migrated || Object.keys(data).length === 0;
      const merge = (key) => {
        const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
        const base = [...(includeLegacy ? old[key] : []), ...(Array.isArray(data[key]) ? data[key] : [])];
        const removed = old[key].filter(item => !current[key].some(other => equal(item,other)));
        const added = current[key].filter(item => !old[key].some(other => equal(item,other)));
        const items = [...base.filter(item => !removed.some(other => equal(item,other))), ...added];
        return items.filter((item,index) => items.findIndex(other => equal(other,item)) === index);
      };
      setSaved(merge('saved')); setLearned(merge('learned')); setPracticed(merge('practiced')); setActivityDays(merge('activityDays'));
      setSessions(merge('sessions').sort((a,b) => String(b?.date || '').localeCompare(String(a?.date || ''))).slice(0,30));
      const settingsValue = {...defaultSettings, ...(includeLegacy ? old.settings : {}), ...(data.settings || {})};
      if (!data.settings?.speechVersion) { settingsValue.sound = true; settingsValue.speechVersion = '2.0.5'; }
      for (const key of Object.keys(defaultSettings)) if (current.settings[key] !== old.settings[key]) settingsValue[key] = current.settings[key];
      setSettings(settingsValue);
      save('signbridge-progress-migrated', true);
    } catch (_) { /* Do not overwrite SQLite with empty state if startup is still in progress. */ progressRetry.current = setTimeout(loadDeviceProgress, 2500); return; }
    syncReady.current = true; setSyncVersion(value => value + 1);
  };

  const navigate = (id) => { setPage(id); setMobileNav(false); };

  const selectRecognitionCategory = (category) => {
    if (!['alphabet','numbers','everyday'].includes(category)) return;
    setLibraryTab(category); setRecognitionCategory(category);
    if (pageRef.current === 'practice') { setPracticeCategory(category); setPracticeIndex(0); }
    if (recognitionCategoryRef.current !== category) {
      recognitionCategoryRef.current = category; candidateRef.current = { letter: '', time: 0, frames: [] };
      motionRef.current = []; wordMotionRef.current = []; lastTyped.current = ''; setDetected(null); setConfidence(0);
    }
  };
  const activeRecognitionCategory = () => pageRef.current === 'practice' ? practiceCategoryRef.current : recognitionCategoryRef.current;

  const handleInstall = async () => {
    if (installed) { setModal('install'); return; }
    if (getInstallPrompt()) {
      const result = await promptInstall();
      if (result === 'accepted') { setInstalled(true); notify('Signbridge is installed. You’re all set!'); }
      else if (result === 'dismissed') notify('No problem — you can install Signbridge later.');
      setInstallAvailable(false);
    } else setModal('install');
  };

  const copyAppLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); notify('App link copied. Open it in your browser to install.'); }
    catch (_) { notify('Copy the address from your browser to share Signbridge.'); }
  };


  const toggleSaved = (letter) => {
    setSaved((current) => current.includes(letter) ? current.filter((item) => item !== letter) : [...current, letter]);
  };

  const recordActivity = () => { const day = new Date().toLocaleDateString('en-CA'); setActivityDays(current => current.includes(day) ? current : [...current, day]); if (isDesktop()) python('activity.record',{day}).catch(()=>{}); };

  const markLearned = (letter) => {
    recordActivity();
    setLearned((current) => current.includes(letter) ? current : [...current, letter]);
    const sign = [...alphabet,...numbers,...everyday].find(item=>item.letter===letter);
    notify(`${sign?.title || letter} marked as learned. Nice work!`);
  };

  const markPracticed = (letter) => {
    recordActivity();
    setPracticed((current) => current.includes(letter) ? current : [...current, letter]);
    const sign = [...alphabet,...numbers,...everyday].find(item=>item.letter===letter);
    notify(`${sign?.title || letter} practiced. Keep it up!`);
  };

  const openSign = (sign, media = 'photo') => { setSelectedSign(sign); setSignMedia(sign.kind==='number'?'photo':media); setModal('sign'); };

  const addLetter = useCallback((letter, manual = false) => {
    if (!letter) return;
    if (!manual && lastTyped.current === letter) return;
    const word = everyday.find(sign => sign.letter === letter)?.title;
    const token = word || letter, previousWord = lastOutputWord.current;
    setTranscript((text) => text + ((word || previousWord) && text && !/\s$/.test(text) ? ' ' : '') + token);
    lastOutputWord.current = Boolean(word); lastTyped.current = letter;
    sessionCount.current += 1;
    recordActivity();
    if (settingsRef.current.sound) speak(token, { cancel: false }).then(result=>{ if (!result.ok && result.error !== 'Speech was interrupted.') notify(result.error || 'Speech is unavailable.'); }).catch(()=>{});
    const currentPractice = practiceCategoryRef.current === 'everyday' ? everyday : practiceCategoryRef.current === 'numbers' ? numbers : alphabet;
    if (pageRef.current === 'practice' && currentPractice[practiceRef.current % currentPractice.length]?.letter === letter) {
      setPracticed((current) => current.includes(letter) ? current : [...current, letter]);
      notify(`Great job! You signed ${word || letter}.`);
    }
  }, [notify]);

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    clearTimeout(pythonPoll.current);
    if (pythonCamera.current) { pythonCamera.current=false; python('camera.stop').catch(()=>{}); }
    setPythonFrame('');
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (faceDetectorRef.current) { try { faceDetectorRef.current.close(); } catch (_) {} faceDetectorRef.current = null; }
    if (landmarkerRef.current) { try { landmarkerRef.current.close(); } catch (_) {} landmarkerRef.current = null; }
    faceFrameRef.current = null; lastFaceRef.current = null;
    setCamera('off'); setHandCount(0); setDetected(null); setConfidence(0); setFps(0);
    candidateRef.current = { letter: '', time: 0, frames: [] }; motionRef.current = []; wordMotionRef.current = []; lastTyped.current = '';
    if (sessionCount.current > 0) {
      setSessions((current) => [{ date: new Date().toISOString(), letters: sessionCount.current }, ...current].slice(0, 30));
      sessionCount.current = 0;
    }
  }, []);

  const drawHand = (landmarks) => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d'); const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!landmarks?.length || !settingsRef.current.landmarks) return;
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#2dd4bf'; ctx.shadowColor = '#14b8a6'; ctx.shadowBlur = 8;
    for (const [a,b] of connections) { ctx.beginPath(); ctx.moveTo(landmarks[a].x*w, landmarks[a].y*h); ctx.lineTo(landmarks[b].x*w, landmarks[b].y*h); ctx.stroke(); }
    ctx.shadowBlur = 0;
    landmarks.forEach((point, index) => { ctx.beginPath(); ctx.arc(point.x*w, point.y*h, index % 4 === 0 ? 5 : 3.5, 0, Math.PI*2); ctx.fillStyle = index % 4 === 0 ? '#99f6e4' : '#ecfdf5'; ctx.fill(); ctx.strokeStyle = '#14b8a6'; ctx.lineWidth = 2; ctx.stroke(); });
    const xs = landmarks.map(p => p.x*w), ys = landmarks.map(p => p.y*h); const x = Math.min(...xs)-22, y = Math.min(...ys)-22, bw = Math.max(...xs)-Math.min(...xs)+44, bh = Math.max(...ys)-Math.min(...ys)+44;
    ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 2; ctx.beginPath();
    [[x,y,1,1],[x+bw,y,-1,1],[x,y+bh,1,-1],[x+bw,y+bh,-1,-1]].forEach(([cx,cy,dx,dy]) => { ctx.moveTo(cx,cy+dy*22); ctx.lineTo(cx,cy); ctx.lineTo(cx+dx*22,cy); }); ctx.stroke();
  };

  const processFrame = (time) => {
    if (isDesktop() || !streamRef.current || !landmarkerRef.current || !videoRef.current || !browserClassifier.current) return;
    if (time - lastFrame.current > 65 && videoRef.current.readyState >= 2) {
      const elapsed = time - lastFrame.current; if (lastFrame.current) setFps(Math.min(30, Math.round(1000/elapsed))); lastFrame.current = time;
      const frameCanvas = faceFrameRef.current;
      if (frameCanvas) frameCanvas.getContext('2d').drawImage(videoRef.current, 0, 0, 640, 480);
      const source = frameCanvas || videoRef.current;
      const result = landmarkerRef.current.detectForVideo(source, time);
      const category = activeRecognitionCategory();
      if (category === 'everyday' && faceDetectorRef.current) {
        try { const faces = faceDetectorRef.current.detectForVideo(source, time).detections || []; if (faces.length) { const face = faces.sort((a,b)=>(b.categories?.[0]?.score||0)-(a.categories?.[0]?.score||0))[0]; const box = face.boundingBox; if (box) lastFaceRef.current = { x:(box.originX+box.width/2)/640, y:(box.originY+box.height/2)/480, w:box.width/640, h:box.height/480, keypoints:face.keypoints || [] }; } } catch (_) {}
      }
      const landmarks = browserClassifier.current.selectHand(result.landmarks, category); setHandCount(landmarks ? 1 : 0); drawHand(landmarks);
      if (landmarks) {
        let prediction;
        if (category === 'everyday') {
          const point = browserClassifier.current.wordMotionPoint(landmarks, time, lastFaceRef.current, result.landmarks); 
          if (point) { wordMotionRef.current.push(point); wordMotionRef.current = wordMotionRef.current.filter(p => time-p.time < 1500); }
          prediction = browserClassifier.current.classify(landmarks, 640, 480, category, wordMotionRef.current, { face: lastFaceRef.current, hands: result.landmarks });
        } else if (category === 'numbers') {
          prediction = browserClassifier.current.classify(landmarks, videoRef.current.videoWidth, videoRef.current.videoHeight, category);
        } else {
          const normal = browserClassifier.current.classify(landmarks, videoRef.current.videoWidth, videoRef.current.videoHeight);
          const mirrored = browserClassifier.current.classify(landmarks.map(p => ({ ...p, x: 1-p.x })), videoRef.current.videoWidth, videoRef.current.videoHeight);
          prediction = normal && mirrored && mirrored.score > normal.score ? mirrored : normal;
          const fingers = [8,12,16,20].map(t => Math.hypot(landmarks[t].x-landmarks[0].x, landmarks[t].y-landmarks[0].y) > Math.hypot(landmarks[t-2].x-landmarks[0].x, landmarks[t-2].y-landmarks[0].y)*1.18);
          const motionTip = fingers[3] && !fingers[0] ? 20 : fingers[0] && !fingers[1] && !fingers[2] && !fingers[3] ? 8 : null;
          if (motionTip) { motionRef.current.push({ x: landmarks[motionTip].x, y: landmarks[motionTip].y, time }); motionRef.current = motionRef.current.filter(p => time-p.time < 1100); }
          else motionRef.current = [];
          const motion = browserClassifier.current.motionLetter(motionRef.current, landmarks);
          if (motion) prediction = { letter: motion, score: 0.82 };
          if (prediction && (prediction.letter === 'J' || prediction.letter === 'Z') && !motion) prediction = null;
        }
        if (prediction && prediction.score * 100 >= settingsRef.current.confidence) {
          setConfidence(Math.round(prediction.score*100)); setDetected(prediction.letter);
          if (candidateRef.current.letter !== prediction.letter) candidateRef.current = { letter: prediction.letter, time, frames: [prediction.score] };
          else candidateRef.current.frames.push(prediction.score);
          if (candidateRef.current.frames.length > 8) candidateRef.current.frames.shift();
          if (candidateRef.current.frames.length >= 5 && time-candidateRef.current.time >= settingsRef.current.holdTime && settingsRef.current.autoType) addLetter(prediction.letter);
        } else { setDetected(null); setConfidence(prediction ? Math.round(prediction.score*100) : 0); candidateRef.current = { letter: '', time: 0, frames: [] }; }
      } else { setDetected(null); setConfidence(0); lastTyped.current = ''; candidateRef.current = { letter: '', time: 0, frames: [] }; motionRef.current = []; wordMotionRef.current = []; }
    }
    rafRef.current = requestAnimationFrame(processFrame);
  };

  const pollPythonFrame = async () => {
    if (!pythonCamera.current) return;
    try {
      const category=activeRecognitionCategory();
      const frame=await python('camera.frame',{settings:{confidence:settingsRef.current.confidence,holdTime:settingsRef.current.holdTime,autoType:settingsRef.current.autoType,category}});
      if (!pythonCamera.current) return;
      if (!frame.category || frame.category === activeRecognitionCategory()) {
        setPythonFrame(frame.frame || ''); setHandCount(frame.handCount || 0); setFps(frame.fps || 0); drawHand(frame.landmarks);
        setDetected(frame.detected || null); setConfidence(frame.confidence || 0);
        if(frame.accepted) addLetter(frame.accepted);
        if(!frame.handCount) lastTyped.current='';
      }
      pythonPoll.current=setTimeout(pollPythonFrame,90);
    } catch(error) { if(pythonCamera.current){pythonCamera.current=false;setCamera('error');setCameraError(error.message); } }
  };

  const startCamera = async () => {
    primeSpeech();
    if (camera === 'on') { stopCamera(); return; }
    clearInterval(demoTimer.current); setDemo(false); setCamera('starting'); setCameraError('');
    try {
      if (isDesktop()) {
        const result=await python('camera.start',{settings:{confidence:settingsRef.current.confidence,holdTime:settingsRef.current.holdTime,autoType:settingsRef.current.autoType,category:activeRecognitionCategory()}});
        pythonCamera.current=true; if(canvasRef.current){canvasRef.current.width=result.width;canvasRef.current.height=result.height;}
        setCamera('on'); notify(activeRecognitionCategory() === 'everyday' ? 'Camera is on. Keep your face and signing hand in view.' : 'Camera is on. Keep one hand in the frame to begin.'); pollPythonFrame(); return;
      }
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access needs HTTPS or localhost. Open this app in a secure browser tab.');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current; video.srcObject = stream; await video.play();
      const { FilesetResolver, HandLandmarker, FaceDetector } = await import('@mediapipe/tasks-vision');
      const [vision, classifier] = await Promise.all([FilesetResolver.forVisionTasks('/wasm'), import('./classifier')]);
      browserClassifier.current=classifier; await classifier.loadClassifier();
      landmarkerRef.current = await HandLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6 });
      try { faceDetectorRef.current = await FaceDetector.createFromOptions(vision, { baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite', delegate: 'CPU' }, runningMode: 'VIDEO', minDetectionConfidence: 0.4 }); } catch (_) { faceDetectorRef.current = null; }
      faceFrameRef.current = document.createElement('canvas'); faceFrameRef.current.width = 640; faceFrameRef.current.height = 480;
      canvasRef.current.width = 640; canvasRef.current.height = 480;
      setCamera('on'); lastFrame.current = 0; rafRef.current = requestAnimationFrame(processFrame);
      notify(activeRecognitionCategory() === 'everyday' ? 'Camera is on. Keep your face and signing hand in view.' : 'Camera is on. Keep one hand in the frame to begin.');
    } catch (error) {
      streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null;
      setCamera('error');
      setCameraError(error.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your browser settings, then try again.' : error.name === 'NotFoundError' ? 'No camera was found. Connect a webcam and try again.' : error.name === 'NotReadableError' ? 'Your camera is being used by another app. Close it and try again.' : error.message || 'Could not start the camera. Please try again.');
    }
  };

  const startDemo = () => {
    stopCamera(); setDemo(true); setHandCount(1); setCamera('demo'); setTranscript(''); lastOutputWord.current=false; setDetected('H'); setConfidence(96);
    const sequence = ['H','E','L','L','O']; let index = 0;
    clearInterval(demoTimer.current);
    demoTimer.current = setInterval(() => { const letter = sequence[index]; setDetected(letter); setConfidence(94 + (index % 3)); setTranscript((text) => text + letter); index++; if (index >= sequence.length) { clearInterval(demoTimer.current); notify('Demo complete. Start your camera to try it yourself.'); } }, 1100);
    notify('Demo mode: sample output, not live webcam detection.');
  };

  const stopDemo = () => { clearInterval(demoTimer.current); setDemo(false); stopCamera(); };
  const copyText = async () => { if (!transcript) { notify('Sign a letter first to create a translation.'); return; } try { await navigator.clipboard.writeText(transcript); notify('Translation copied to clipboard.'); } catch { notify('Clipboard access is unavailable in this browser.'); } };
  const speakText = async () => { if (!transcript) { notify('Sign a letter, number or everyday sign first to hear it spoken.'); return; } const result = await speak(transcript); if (!result.ok) notify(result.error || 'Speech is unavailable.'); };
  const hearSign = async (sign) => { const result = await speak(sign?.speech || sign?.title || sign?.letter || ''); if (!result.ok) notify(result.error || 'Speech is unavailable.'); };
  const sourceLabel = (url = '') => /handspeak/i.test(url) ? 'Handspeak' : /lifeprint/i.test(url) ? 'Lifeprint / ASL University' : /pocketsign/i.test(url) ? 'PocketSign' : /signasl/i.test(url) ? 'StartASL / SignASL' : 'AISA School';
  const downloadText = () => { if (!transcript) return; const url = URL.createObjectURL(new Blob([transcript], { type: 'text/plain' })); const a = document.createElement('a'); a.href = url; a.download = 'signbridge-translation.txt'; a.click(); URL.revokeObjectURL(url); notify('Translation downloaded.'); };

  const baseSigns = libraryTab === 'everyday' ? everyday : libraryTab === 'numbers' ? numbers : libraryTab === 'saved' ? [...alphabet, ...everyday, ...numbers].filter(s => saved.includes(s.letter)) : alphabet;
  const searchPool = search && libraryTab === 'alphabet' ? [...alphabet,...numbers,...everyday] : baseSigns;
  const localMatches = searchPool.filter(s => `${s.title} ${s.letter} ${s.description}`.toLowerCase().includes(search.toLowerCase()));
  const filteredSigns = search && !localMatches.length && remoteSigns?.length ? remoteSigns : localMatches;
  const visibleSigns = page === 'learn' || search || libraryTab === 'saved' ? filteredSigns : filteredSigns.slice(0,4);
  const learnedLetters = learned.filter(letter => alphabet.some(sign => sign.letter === letter));
  const allSigns = [...alphabet,...numbers,...everyday];
  const learnedSigns = learned.filter(letter => allSigns.some(sign => sign.letter === letter));
  const practicedSigns = practiced.filter(letter => allSigns.some(sign => sign.letter === letter));
  const today = new Date(); today.setHours(0,0,0,0);
  let streak = 0; const daySet = new Set(activityDays);
  for (let i = 0; i < 365; i++) { const date = new Date(today); date.setDate(date.getDate()-i); if (daySet.has(date.toLocaleDateString('en-CA'))) streak++; else if (i === 0 && daySet.has(new Date(date.getTime()-86400000).toLocaleDateString('en-CA'))) continue; else break; }

  const renderLibrary = (full = false) => <section className={`panel library-panel ${full ? 'full-library' : ''}`}>
    <div className="panel-heading"><div className="heading-icon"><BookOpen size={18}/></div><h2>Learn sign language</h2>{!full && <button className="text-link" onClick={() => navigate('learn')}>View all <ArrowRight size={14}/></button>}{full && <span className="count-pill">{alphabet.length + numbers.length + everyday.length} signs</span>}</div>
    <p className="panel-subtitle">A little practice goes a long way.</p>
    <div className="library-tabs" role="tablist" aria-label="Sign categories">{[['alphabet','Alphabet'],['numbers','Numbers'],['everyday','Everyday signs'],['saved','Saved']].map(([id,label]) => <button key={id} role="tab" aria-selected={libraryTab === id} className={libraryTab === id ? 'active' : ''} onClick={() => { if(id==='saved') setLibraryTab(id); else selectRecognitionCategory(id); setSearch(''); if(id==='numbers') setMediaFilter('photo'); }}>{label}{id === 'saved' && saved.length > 0 && <span className="tab-count">{saved.length}</span>}</button>)}</div>
    <div className="search-row"><div className="search-input"><Search size={16}/><input aria-label="Search signs" placeholder="Search signs..." value={search} onChange={e => setSearch(e.target.value)}/>{search && <button aria-label="Clear search" onClick={() => setSearch('')}><X size={14}/></button>}</div><button className={`filter-button ${mediaFilter !== 'all' ? 'active' : ''}`} aria-label="Filter by media type" title="Filter by media type" onClick={() => { if(libraryTab==='numbers') {setMediaFilter('photo');return;} setMediaFilter(mediaFilter === 'all' ? 'video' : mediaFilter === 'video' ? 'photo' : 'all'); }}><Settings2 size={17}/></button></div>
    <div className="library-meta"><span>{libraryTab === 'alphabet' ? 'ASL alphabet' : libraryTab === 'numbers' ? 'ASL numbers' : libraryTab === 'saved' ? 'Your saved signs' : 'Everyday essentials'} <span className="muted">· {filteredSigns.length} signs</span></span><div className="media-toggle"><button className={mediaFilter === 'all' || mediaFilter === 'photo' ? 'active' : ''} title="Show photos" onClick={() => setMediaFilter('photo')}><ImageIcon size={13}/> Photos</button><button className={mediaFilter === 'video' ? 'active' : ''} title="Show videos" disabled={libraryTab==='numbers'} onClick={() => setMediaFilter('video')}><Play size={12}/> Videos</button></div></div>
    {visibleSigns.length > 0 ? <div className="sign-grid">{visibleSigns.map((sign,index) => <div className={`sign-card sign-color-${index % 4}`} key={sign.letter}>
      <button className="sign-open" onClick={() => openSign(sign, mediaFilter === 'video' ? 'video' : 'photo')} aria-label={`Learn ${sign.title}`}>
        <div className="sign-art"><span className="sign-letter">{sign.letter.length === 1 ? sign.letter : ''}</span>{sign.kind === 'number' ? <img className="number-photo" src={sign.image} alt={`ASL number ${sign.letter}`} loading="lazy"/> : sign.letter.length === 1 && !sign.motion ? <img src={`/signs/${sign.letter}-card.webp`} alt={`ASL handshape for ${sign.letter}`} loading="lazy"/> : sign.motion ? <div className="motion-art"><img src={`/signs/${sign.letter === 'J' ? 'I' : 'D'}-card.webp`} alt={`Starting pose for ${sign.letter}`}/><span className="motion-path">{sign.letter === 'J' ? '↶' : '↯'}</span></div> : <img className="everyday-photo" src={`/signs/${sign.letter}-card.webp`} alt={`ASL demonstration of ${sign.title}`} loading="lazy"/>}<span className="sign-media-badge">{sign.kind === 'number' ? <><ImageIcon size={11}/> Diagram</> : sign.motion ? <><Video size={11}/> Motion</> : mediaFilter === 'video' ? <><Play size={10}/> Video</> : <><ImageIcon size={11}/> Photo</>}</span></div>
        <div className="sign-card-footer"><span>{sign.title}</span><span className="mini-play"><Play size={11} fill="currentColor"/></span></div>
      </button><button className="card-speaker icon-button speaker-button" aria-label={`Hear ${sign.title}`} title="Hear this sign" onClick={()=>hearSign(sign)}><Volume2 size={14}/></button><button className={`bookmark-button ${saved.includes(sign.letter) ? 'saved' : ''}`} onClick={() => toggleSaved(sign.letter)} aria-label={`${saved.includes(sign.letter) ? 'Unsave' : 'Save'} ${sign.title}`} title={saved.includes(sign.letter) ? 'Remove from saved' : 'Save sign'}><Bookmark size={15} fill={saved.includes(sign.letter) ? 'currentColor' : 'none'}/></button>
    </div>)}</div> : <div className="empty-library"><Search size={28}/><h3>{libraryTab === 'saved' ? 'Your favorites, all in one place' : 'No signs found'}</h3><p>{libraryTab === 'saved' ? 'Tap the bookmark on any sign to save it here.' : 'Try a letter, like A, or a word, like hello.'}</p></div>}
    {!full && libraryTab === 'alphabet' && !search && <button className="all-signs-button" onClick={() => navigate('learn')}>Explore all 26 letters <ArrowRight size={15}/></button>}
    <div className="learning-tip"><span><Lightbulb size={18}/></span><div><strong>Small signs. Big connections.</strong><p>Start with letters, then try numbers and everyday signs!</p></div></div>
  </section>;

  const renderCamera = () => <section className={`panel camera-panel ${expanded ? 'expanded' : ''}`}>
    <div className="panel-heading"><div className="heading-icon"><Video size={18}/></div><h2>Live camera</h2><span className={`status-pill ${camera === 'on' ? 'live' : camera === 'demo' ? 'demo' : ''}`}><i/>{camera === 'on' ? 'Live' : camera === 'demo' ? 'Demo' : camera === 'starting' ? 'Starting' : 'Camera off'}</span><div className="heading-actions"><button className="icon-button" title="Camera settings" aria-label="Camera settings" onClick={() => setModal('settings')}><Settings2 size={18}/></button><button className="icon-button" title={expanded ? 'Exit expanded view' : 'Expand camera'} aria-label={expanded ? 'Exit expanded view' : 'Expand camera'} onClick={() => setExpanded(!expanded)}>{expanded ? <X size={18}/> : <Expand size={18}/>}</button></div></div>
    <div className={`camera-stage ${camera === 'on' ? 'is-live' : ''}`}>
      <img className="hand-preview" src="/hand-preview.webp" alt="Illustration of a hand with tracking points; demo preview"/>
      {isDesktop() ? pythonFrame && <img className={`webcam ${camera === 'on' ? 'visible' : ''} ${settings.mirror ? 'mirrored' : ''}`} src={pythonFrame} alt="Live webcam processed locally by Python"/> : <video ref={videoRef} className={`webcam ${camera === 'on' ? 'visible' : ''} ${settings.mirror ? 'mirrored' : ''}`} autoPlay playsInline muted/>}
      <canvas ref={canvasRef} className={`landmarks ${settings.mirror ? 'mirrored' : ''}`}/>
      <div className="camera-grid"/>
      <div className="camera-vignette"/>
      <div className="stage-top"><span className="demo-badge"><i/>{camera === 'on' ? 'LIVE FEED' : camera === 'demo' ? 'DEMO MODE' : 'DEMO PREVIEW'}</span><span className="resolution"><span/> {camera === 'on' ? `${fps || '—'} FPS` : '21 points'}</span></div>
      {camera !== 'on' && <svg className="demo-skeleton" viewBox="0 0 640 360" fill="none" aria-hidden="true"><defs><filter id="glow"><feGaussianBlur stdDeviation="3"/></filter></defs><g stroke="#2dd4bf" strokeWidth="4" filter="url(#glow)" opacity=".7">{connections.map(([a,b]) => <line key={`${a}-${b}`} x1={demoPoints[a][0]} y1={demoPoints[a][1]} x2={demoPoints[b][0]} y2={demoPoints[b][1]}/>)}</g><g stroke="#5eead4" strokeWidth="1.5">{connections.map(([a,b]) => <line key={`${a}-${b}`} x1={demoPoints[a][0]} y1={demoPoints[a][1]} x2={demoPoints[b][0]} y2={demoPoints[b][1]}/>)}</g>{demoPoints.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%4===0?3.5:2.5} fill="#ccfbf1" stroke="#14b8a6" strokeWidth="1.4"/>)}</svg>}
      {camera !== 'on' && <div className="scan-frame"><i/><i/><i/><i/></div>}
      <div className="stage-bottom"><span className="tracking-status"><ScanLine size={14}/>{camera === 'on' ? handCount ? 'Hand detected · 21 landmarks' : 'Looking for your hand...' : 'Hand tracking preview'}</span><span className="privacy-mini"><LockKeyhole size={12}/> Private & secure</span></div>
      {camera === 'error' && <div className="camera-error"><CameraOff size={28}/><strong>Let’s get your camera ready</strong><p>{cameraError}</p><button onClick={startCamera}>Try again <RotateCcw size={14}/></button></div>}
      {camera === 'starting' && <div className="camera-error loading"><LoaderCircle className="spin" size={32}/><strong>Getting your camera ready...</strong><p>Allow camera access when your browser asks.</p></div>}
    </div>
    <div className="camera-controls"><div className="camera-hint recognition-mode"><select className="recognition-category" aria-label="Recognition category" title="Choose what the live camera recognizes" value={page === 'practice' ? practiceCategory : recognitionCategory} onChange={e => selectRecognitionCategory(e.target.value)}><option value="alphabet">Alphabet</option><option value="numbers">Numbers</option><option value="everyday">Everyday signs</option></select></div><button className={`primary-button camera-start ${camera === 'on' || camera === 'demo' ? 'stop' : ''}`} onClick={camera === 'demo' ? stopDemo : startCamera} disabled={camera === 'starting'}>{camera === 'starting' ? <LoaderCircle size={17} className="spin"/> : camera === 'on' || camera === 'demo' ? <CameraOff size={17}/> : <Camera size={17}/>} {camera === 'starting' ? 'Starting...' : camera === 'on' ? 'Stop camera' : camera === 'demo' ? 'Stop demo' : 'Start camera'}</button><button className="demo-link" onClick={demo ? stopDemo : startDemo}>{demo ? <Pause size={13}/> : <Play size={13}/>} {demo ? 'Stop demo' : 'Try demo'}</button></div>
    <div className="camera-note"><ShieldCheck size={13}/><span>Your video stays on your device. Always.</span></div>
  </section>;

  const renderTranslation = () => <section className="panel translation-panel"><div className="panel-heading"><div className="heading-icon"><Languages size={18}/></div><h2>Live translation</h2><span className="language-pill">English</span><div className="heading-actions"><button className="icon-button" aria-label="Copy translation" title="Copy translation" onClick={copyText}><Copy size={17}/></button><button className="icon-button" aria-label="Speak translation" title="Speak translation" onClick={speakText}><Volume2 size={18}/></button><button className="icon-button" aria-label="Clear translation" title="Clear translation" onClick={() => { setTranscript(''); lastTyped.current = ''; lastOutputWord.current=false; notify('Translation cleared.'); }}><Trash2 size={17}/></button></div></div>
    <div className={`translation-output ${transcript ? 'has-text' : ''}`} aria-live="polite" aria-atomic="true"><span>{transcript || 'Your signs will appear here...'}</span><i/>{!transcript && <span className="output-hint">Start your camera and make a sign.</span>}</div>
    <div className="translation-footer"><div className="confidence"><span className="confidence-dot"/><span>Confidence</span><strong>{confidence ? `${confidence}%` : '—'}</strong><div className="confidence-track"><i style={{width: `${confidence}%`}}/></div></div><div className="translation-actions"><button title="Add a space" aria-label="Add a space" onClick={() => setTranscript(t => t + ' ')}>Space</button><button title="Delete last character" aria-label="Delete last character" onClick={() => setTranscript(t => t.slice(0,-1))}>⌫</button><button title="Download translation" aria-label="Download translation" onClick={downloadText}><ArrowDownToLine size={15}/></button><button className="add-letter" disabled={!detected} onClick={() => addLetter(detected, true)}>Add {everyday.find(sign => sign.letter === detected)?.title || detected || 'letter'} <ArrowRight size={13}/></button></div></div>
  </section>;

  return <div className="app-shell">
    {mobileNav && <div className="nav-scrim" onClick={() => setMobileNav(false)}/>}
    <aside className={`sidebar ${mobileNav ? 'open' : ''}`}><div className="sidebar-brand"><Logo/><button className="mobile-close icon-button" onClick={() => setMobileNav(false)} aria-label="Close navigation"><X size={20}/></button></div><div className="nav-label">WORKSPACE</div><nav>{Object.entries(pageNames).map(([id,label]) => { const Icon = icons[id]; return <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => navigate(id)}><Icon size={19}/><span>{label}</span>{id === 'translator' && <span className="nav-live-dot"/>}</button>; })}</nav>
      <div className="sidebar-bottom"><div className="streak-card"><div className="streak-heading"><span className="flame"><Flame size={19}/></span><strong>{streak ? `${streak} day streak` : 'A little every day'}</strong></div><p>{streak ? 'Keep the connection going.' : 'Build a habit. Make a connection.'}</p><div className="week-dots">{['M','T','W','T','F','S','S'].map((d,i)=><div key={i} className={i === (new Date().getDay()+6)%7 ? 'today' : ''}><span>{i === (new Date().getDay()+6)%7 && streak ? <Check size={12}/> : d}</span><i/></div>)}</div><button onClick={() => navigate('practice')}>Let’s practice <ArrowRight size={14}/></button></div><button className="nav-item utility" onClick={() => { setModal('help'); setHelpTab('guide'); }}><CircleHelp size={18}/><span>Help & feedback</span></button><button className="nav-item utility" onClick={() => setModal('settings')}><Settings2 size={18}/><span>Settings</span></button><div className="user-profile"><div className="avatar"><Monitor size={18}/></div><div><strong>Your workspace</strong><span>Progress stays on this PC</span></div></div></div>
    </aside>
    <main className="main"><header className="topbar"><div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={21}/></button><span>Workspace</span><ChevronRight size={13}/><strong>{pageNames[page]}</strong></div><div className="topbar-right"><button className={`install-app-button ${installed ? 'installed' : ''}`} onClick={handleInstall} aria-label={installed ? 'Signbridge app installed' : 'Download Signbridge app'} title={installed ? 'Signbridge is installed' : 'Install Signbridge on your device'}>{installed ? <Check size={15}/> : <ArrowDownToLine size={15}/>}<span>{window.signbridgeDesktop?.isDesktop ? 'Desktop app' : installed ? 'App installed' : 'Download app'}</span></button><span className={`private-status ${!online ? 'offline' : ''}`}><i/> {!online ? offlineReady ? 'Offline · ready' : 'Offline' : 'On-device & private'}</span><div className="notification-wrap"><button className="icon-button notification-button" aria-label="Notifications" onClick={() => setNotificationOpen(!notificationOpen)}><Bell size={19}/><i/></button>{notificationOpen && <div className="popover notifications"><strong>You’re all caught up</strong><p>Your camera stays private. No video is uploaded or stored.</p><span><ShieldCheck size={15}/> Privacy comes first.</span></div>}</div><button className="top-avatar" aria-label="Open local progress" title="Progress stays on this PC" onClick={() => navigate('progress')}><Monitor size={18}/></button></div></header>
      <div className="main-content"><div className="page-heading"><div><div className="eyebrow"><span/> {page === 'translator' ? 'A LITTLE SIGN. A BIG CONNECTION.' : page === 'learn' ? 'LEARN AT YOUR OWN PACE' : page === 'practice' ? 'ONE SIGN AT A TIME' : page === 'quiz' ? 'LEARN. TRY. CONNECT.' : 'EVERY SIGN IS A STEP FORWARD'}</div><h1>{page === 'translator' ? 'Turn signs into words.' : page === 'learn' ? 'Make a new connection.' : page === 'practice' ? 'Practice makes progress.' : page === 'quiz' ? 'Put your signs to the test.' : 'Look how far you’ve come.'}</h1><p>{page === 'translator' ? 'Let your hands do the talking. Learn, practice, and connect in real time.' : page === 'learn' ? 'Explore handshapes, watch demonstrations, and build your confidence.' : page === 'practice' ? 'Follow the handshape, hold it steady, and let your hands do the talking.' : page === 'quiz' ? 'Test your knowledge and pick up where you left off.' : 'Your learning journey, saved privately on this PC. No cloud sync.'}</p></div><div className="page-actions"><button className="secondary-button how-button" onClick={() => { setModal('help'); setHelpTab('guide'); }}><CircleHelp size={16}/> How it works</button><div className="language-wrap"><button className="secondary-button language-select" onClick={() => setLanguageOpen(!languageOpen)}><span className="flag">🇺🇸</span> ASL <ChevronDown size={14}/></button>{languageOpen && <div className="popover language-menu"><strong>Sign language</strong><button onClick={() => setLanguageOpen(false)}><span>🇺🇸</span><div><b>American Sign Language</b><small>ASL · Available</small></div><Check size={16}/></button><div className="language-disabled"><span>🇮🇳</span><div><b>Indian Sign Language</b><small>Coming soon · A distinct language</small></div></div><p>Recognition supports ASL letters, numbers and {everyday.length} everyday signs, not full sentences.</p></div>}</div></div></div>
        {page === 'translator' && <><div className="workspace-grid"><div className="left-column">{renderCamera()}{renderTranslation()}</div><div className="right-column">{renderLibrary()}</div></div><div className="feature-strip"><div><span className="feature-icon violet"><ShieldCheck size={19}/></span><div><strong>Private by design</strong><p>No video uploads. Ever.</p></div></div><div><span className="feature-icon blue"><Zap size={19}/></span><div><strong>Real-time feedback</strong><p>See your signs come to life.</p></div></div><div><span className="feature-icon pink"><Heart size={19}/></span><div><strong>Made for everyone</strong><p>Learn at your own pace.</p></div></div></div></>}
        {page === 'learn' && renderLibrary(true)}
        {page === 'practice' && <><div className="practice-category" aria-label="Practice categories"><span>Practice:</span>{[['alphabet','Alphabet'],['numbers','Numbers'],['everyday','Everyday signs']].map(([id,label])=><button key={id} className={practiceCategory===id?'active':''} aria-pressed={practiceCategory===id} onClick={()=>{setPracticeCategory(id);setPracticeIndex(0);selectRecognitionCategory(id);}}>{label}</button>)}</div><div className="practice-banner"><div className={`practice-target ${practiceSign.letter.length>1?'word':''}`}>{practiceSign.kind==='number'?practiceSign.letter:practiceSign.letter.length===1?practiceSign.letter:practiceSign.title}</div><div><span className="eyebrow">YOUR NEXT SIGN · {practiceIndex+1} / {practiceSigns.length}</span><h2>Let’s sign {practiceSign.title.startsWith('Letter ')?practiceSign.letter:practiceSign.title.startsWith('Number ')?practiceSign.letter:practiceSign.title}</h2><p>{practiceSign.description}</p></div><div className="practice-buttons"><button className="secondary-button speaker-button" aria-label="Hear practice sign" title="Hear this sign" onClick={()=>hearSign(practiceSign)}><Volume2 size={17}/><span>Hear sign</span></button><button className="secondary-button" onClick={() => openSign(practiceSign, practiceSign.kind==='number'?'photo':'video')}><Play size={15}/> Watch sign</button><button className="primary-button" onClick={() => setPracticeIndex((practiceIndex+1)%practiceSigns.length)}>Next sign <ArrowRight size={15}/></button></div></div><div className="workspace-grid"><div className="left-column">{renderCamera()}{renderTranslation()}</div><div className="right-column">{renderLibrary()}<button className="secondary-button manual-practice" onClick={() => markPracticed(practiceSign.letter)}><CheckCheck size={17}/> I practiced this sign</button></div></div></>}
        {page === 'quiz' && <Quiz onExit={() => navigate('translator')} notify={notify}/>}
        {page === 'progress' && <><div className="progress-stats"><div className="panel"><span className="feature-icon violet"><BookOpen size={22}/></span><strong>{learnedSigns.length}<small>/ {allSigns.length}</small></strong><p>Signs learned</p></div><div className="panel"><span className="feature-icon blue"><Target size={22}/></span><strong>{practicedSigns.length}<small>/ {allSigns.length}</small></strong><p>Signs practiced</p></div><div className="panel"><span className="feature-icon pink"><Flame size={22}/></span><strong>{streak}<small> days</small></strong><p>Practice days</p></div><div className="panel"><span className="feature-icon green"><Bookmark size={22}/></span><strong>{saved.length}</strong><p>Saved signs</p></div></div><section className="panel progress-panel"><div className="panel-heading"><div className="heading-icon"><ChartNoAxesCombined size={18}/></div><h2>Your alphabet journey</h2><span className="count-pill">{Math.round(learnedLetters.length/26*100)}% complete</span></div><p>Tap any letter to learn it. Mark it as learned to track your progress.</p><div className="progress-alphabet">{alphabet.map(s => <button key={s.letter} className={learned.includes(s.letter) ? 'learned' : ''} onClick={() => openSign(s)}>{s.letter}{learned.includes(s.letter) && <Check size={13}/>}</button>)}</div><div className="progress-track"><i style={{width: `${learnedLetters.length/26*100}%`}}/></div></section><section className="panel recent-panel"><h2>Recent practice</h2>{sessions.length ? sessions.slice(0,5).map((s,i)=><div className="session-row" key={i}><span><Camera size={18}/></span><div><strong>Sign practice</strong><p>{new Date(s.date).toLocaleString()}</p></div><b>{s.letters} signs</b></div>) : <div className="empty-progress"><Sparkles size={30}/><h3>Your journey starts with one sign.</h3><p>Start a camera session to see your practice history here.</p><button className="primary-button" onClick={() => navigate('practice')}>Start practicing <ArrowRight size={15}/></button></div>}</section></>}
        <footer className="footer"><span>Made for connection. Built with care.</span><span>ASL alphabet, numbers & everyday signs <i/> <button onClick={() => setModal('about')}>About recognition <ExternalLink size={11}/></button></span></footer>
      </div>
    </main>
    {toast && <div className="toast" role="status"><CircleCheck size={18}/><span>{toast}</span><button aria-label="Dismiss notification" onClick={() => setToast('')}><X size={15}/></button></div>}
    {modal && <div className="modal-backdrop" onClick={() => setModal(null)}><section className={`modal ${modal === 'sign' ? 'sign-modal' : ''}`} role="dialog" aria-modal="true" aria-label={modal === 'sign' ? selectedSign?.title : modal === 'settings' ? 'Settings' : 'Help and information'} onClick={e => e.stopPropagation()}><button className="modal-close icon-button" aria-label="Close dialog" onClick={() => setModal(null)}><X size={21}/></button>
      {modal === 'sign' && selectedSign && <><div className="modal-eyebrow"><BookOpen size={16}/> LEARN ASL</div><div className="modal-title-row"><h2>{selectedSign.title}</h2><button className="icon-button speaker-button" aria-label="Hear sign" title="Hear this sign" onClick={()=>hearSign(selectedSign)}><Volume2 size={20}/></button></div><p className="modal-subtitle">{selectedSign.motion ? 'A moving letter — watch the video to see the full sign.' : 'Look closely, then try it yourself.'}</p><div className="sign-media-tabs"><button className={signMedia === 'photo' ? 'active' : ''} onClick={() => setSignMedia('photo')}><ImageIcon size={16}/> Photo</button>{selectedSign.kind !== 'number' && <button className={signMedia === 'video' ? 'active' : ''} onClick={() => setSignMedia('video')}><Video size={16}/> Video</button>}</div><div className="sign-media-stage">{signMedia === 'video' ? <video key={selectedSign.letter} controls autoPlay loop playsInline poster={selectedSign.motion ? `/signs/${selectedSign.letter === 'J' ? 'I' : 'D'}.jpg` : `/signs/${selectedSign.letter}.jpg`}><source src={`/signs/${selectedSign.letter}.mp4`} type="video/mp4"/>Your browser does not support video playback.</video> : !selectedSign.motion ? <img src={selectedSign.image || `/signs/${selectedSign.letter}.jpg`} alt={`How to sign ${selectedSign.letter} in ASL`}/> : selectedSign.motion ? <div className="motion-detail"><Hand size={100}/><span>{selectedSign.letter}</span><p>This sign needs movement. <button onClick={() => setSignMedia('video')}>Watch the video <Play size={13}/></button></p></div> : <div className="everyday-detail"><span>{selectedSign.emoji}</span><h3>{selectedSign.title}</h3><p>{selectedSign.description}</p><a href={selectedSign.video} target="_blank" rel="noreferrer">Watch a demonstration <ExternalLink size={15}/></a></div>}</div><div className="sign-description"><h3>How to sign it</h3><p>{selectedSign.description}</p><div><Lightbulb size={17}/><span>{selectedSign.tip}</span></div></div><div className="modal-actions"><button className="secondary-button" onClick={() => toggleSaved(selectedSign.letter)}><Bookmark size={16} fill={saved.includes(selectedSign.letter) ? 'currentColor' : 'none'}/>{saved.includes(selectedSign.letter) ? 'Saved' : 'Save sign'}</button><button className="primary-button" onClick={() => markLearned(selectedSign.letter)}><Check size={17}/>{learned.includes(selectedSign.letter) ? 'Learned' : 'Mark as learned'}</button></div><p className="source-note">{selectedSign.kind === 'number' ? <>Diagram: Signbridge learning guide · Live recognition available in Numbers mode.</> : <>{selectedSign.letter.length === 1 ? <>Photo reference: <a href={`https://www.strongasl.com/american-sign-language-dictionary/alphabet/${selectedSign.letter.toLowerCase()}`} target="_blank" rel="noreferrer">Strong ASL</a> · </> : null}Video: <a href={selectedSign.source || everyday.find(s=>s.letter===selectedSign.letter)?.video || `https://www.aisa.solutions/asl/signs/letter-${selectedSign.letter.toLowerCase()}`} target="_blank" rel="noreferrer">{sourceLabel(selectedSign.source || everyday.find(s=>s.letter===selectedSign.letter)?.video)}</a></>}</p></>}
      {modal === 'settings' && <><div className="modal-eyebrow"><Settings2 size={16}/> MAKE IT YOURS</div><h2>Settings</h2><p className="modal-subtitle">A comfortable setup makes all the difference.</p><div className="settings-list"><Toggle label="Mirror camera" description="See yourself as you would in a mirror." checked={settings.mirror} onChange={value => setSettings(s => ({...s,mirror:value}))}/><Toggle label="Show hand landmarks" description="Display the 21 tracking points on your hand." checked={settings.landmarks} onChange={value => setSettings(s => ({...s,landmarks:value}))}/><Toggle label="Automatically add signs" description="Add a letter, number or everyday sign after holding it steady." checked={settings.autoType} onChange={value => setSettings(s => ({...s,autoType:value}))}/><Toggle label="Speak detected signs" description="Hear letters, numbers and everyday signs as they are recognized." checked={settings.sound} onChange={value => setSettings(s => ({...s,sound:value}))}/><div className="setting-row range-row"><div><strong>Confidence threshold</strong><p>Higher values reduce guesses, but need clearer signs.</p></div><div><input aria-label="Confidence threshold" type="range" min="50" max="95" step="5" value={settings.confidence} onChange={e => setSettings(s => ({...s,confidence:Number(e.target.value)}))}/><span>{settings.confidence}%</span></div></div><div className="setting-row"><div><strong>Hold time</strong><p>How long to hold a sign before adding it.</p></div><select aria-label="Hold time" value={settings.holdTime} onChange={e => setSettings(s => ({...s,holdTime:Number(e.target.value)}))}><option value="600">0.6 seconds</option><option value="900">0.9 seconds</option><option value="1200">1.2 seconds</option><option value="1800">1.8 seconds</option></select></div></div><button className="primary-button full-width" onClick={() => setModal(null)}>Done <Check size={16}/></button></>}
      {modal === 'help' && <><div className="modal-eyebrow"><CircleHelp size={16}/> WE’RE HERE TO HELP</div><h2>A little help goes a long way.</h2><div className="help-tabs"><button className={helpTab === 'guide' ? 'active' : ''} onClick={() => setHelpTab('guide')}>Getting started</button><button className={helpTab === 'faq' ? 'active' : ''} onClick={() => setHelpTab('faq')}>Common questions</button></div>{helpTab === 'guide' ? <><div className="guide-step"><span>1</span><div><h3>Find your light</h3><p>Face a light source and keep your hand against a simple background.</p></div></div><div className="guide-step"><span>2</span><div><h3>Start your camera</h3><p>Allow camera access. Keep one hand inside the frame, palm facing the camera.</p></div></div><div className="guide-step"><span>3</span><div><h3>Make a connection</h3><p>Hold a clear ASL letter for about a second. Lower your hand between repeated letters.</p></div></div><button className="primary-button full-width" onClick={() => { setModal(null); navigate('translator'); if (camera !== 'on') setTimeout(startCamera, 100); }}>Let’s get started <ArrowRight size={16}/></button></> : <div className="faq"><details open><summary>Does this translate full sign language?</summary><p>No. This version recognizes ASL letters, numbers 0–9 and {everyday.length} everyday signs, not full ASL grammar or sentences. J, Z and moving everyday signs may need practice. Keep your face and signing hand visible for everyday signs.</p></details><details><summary>Is my camera recorded?</summary><p>No. Windows processing runs locally in Python. Video is never uploaded or stored. Saved signs and progress stay on this PC in a local database. No cloud sync.</p></details><details><summary>Why is recognition not accurate?</summary><p>Try better lighting, a plain background, and a steady hand. Keep the entire hand visible. The model is experimental and can confuse similar handshapes.</p></details><details><summary>Can I use Indian Sign Language?</summary><p>Indian Sign Language is distinct from ASL. This version currently supports ASL only; ISL is not available yet.</p></details></div>}</>}
      {modal === 'install' && window.signbridgeDesktop?.isDesktop && <><div className="modal-eyebrow"><Monitor size={16}/> SIGNBRIDGE FOR WINDOWS</div><h2>Your desktop app is ready.</h2><p className="modal-subtitle">No web server or internet connection required.</p><div className="offline-pack ready"><div><CircleCheck size={22}/><div><strong>Everything is included</strong><p>The recognition models, hand references, and learning videos are bundled with this app. Your camera stays private.</p></div></div></div><button className="primary-button full-width" onClick={() => setModal(null)}>Got it <Check size={16}/></button>{isDesktop() && <button className="secondary-button full-width diagnostics-button" onClick={() => window.signbridgeDesktop.diagnostics()}>Open Python diagnostics</button>}</>}
      {modal === 'install' && !window.signbridgeDesktop?.isDesktop && <><div className="modal-eyebrow"><ArrowDownToLine size={16}/> TAKE IT WITH YOU</div><div className="install-hero"><img src="/icons/icon-192.png" alt="Signbridge app icon"/><div><h2>Signbridge, on your device.</h2><p>Install it like an app. No app store needed.</p></div></div><div className="install-benefits"><span><WifiOff size={16}/> Offline learning</span><span><ShieldCheck size={16}/> Private by design</span><span><Zap size={16}/> One-tap access</span></div><div className={`offline-pack ${offlineReady ? 'ready' : ''}`}><div>{offlineReady ? <CircleCheck size={22}/> : <LoaderCircle size={22} className="spin"/>}<div><strong>{offlineReady ? 'Offline pack ready' : offlineSupported ? 'Preparing offline access…' : 'Open in a browser tab to install'}</strong><p>{offlineReady ? 'The app, recognition models, photos, and videos are saved on this device.' : offlineSupported ? 'The app is saving its models and learning library in the background.' : 'Some embedded previews block installation. Open Signbridge in a new tab first.'}</p></div></div>{offlineSupported && !offlineReady && <><div className="offline-progress"><i style={{width: `${offlineProgress.total ? Math.round(offlineProgress.done/offlineProgress.total*100) : 8}%`}}/></div><div className="offline-progress-label"><span>{offlineProgress.total ? `${offlineProgress.done} / ${offlineProgress.total} files` : 'Starting download…'}</span><button onClick={prepareOffline}>Retry download</button></div></>}</div><div className="install-tabs"><button className={installPlatform === 'desktop' ? 'active' : ''} onClick={() => setInstallPlatform('desktop')}><Monitor size={15}/> Desktop</button><button className={installPlatform === 'android' ? 'active' : ''} onClick={() => setInstallPlatform('android')}><Smartphone size={15}/> Android</button><button className={installPlatform === 'ios' ? 'active' : ''} onClick={() => setInstallPlatform('ios')}><Smartphone size={15}/> iPhone / iPad</button></div><div className="install-instructions">{installPlatform === 'desktop' ? <><p><b>1.</b> Open Signbridge in Chrome or Edge.</p><p><b>2.</b> Open the browser menu <span>⋮</span> and choose <strong>Install Signbridge</strong> or <strong>Apps → Install this site as an app</strong>.</p><p><b>3.</b> Confirm Install. Find Signbridge in your apps or Start menu.</p></> : installPlatform === 'android' ? <><p><b>1.</b> Open Signbridge in Chrome on Android.</p><p><b>2.</b> Tap the browser menu <span>⋮</span>, then <strong>Add to Home screen</strong>.</p><p><b>3.</b> Choose <strong>Install</strong> and confirm.</p></> : <><p><b>1.</b> Open Signbridge in Safari on your iPhone or iPad.</p><p><b>2.</b> Tap the <strong>Share</strong> button, then <strong>Add to Home Screen</strong>.</p><p><b>3.</b> Tap <strong>Add</strong>. Signbridge will appear like any other app.</p></>}</div><div className="install-actions"><button className="secondary-button" onClick={copyAppLink}><Copy size={15}/> Copy link</button>{installAvailable && !installed ? <button className="primary-button" onClick={handleInstall}><ArrowDownToLine size={16}/> Install Signbridge</button> : installed ? <button className="primary-button" disabled><Check size={16}/> Installed</button> : <button className="primary-button" onClick={() => window.open(window.location.href, '_blank', 'noopener,noreferrer')}><ExternalLink size={16}/> Open in new tab</button>}</div><p className="install-note">Installation requires HTTPS. If this is an embedded preview, open it in a new tab first.</p></>}
      {modal === 'about' && <><div className="modal-eyebrow"><ShieldCheck size={16}/> TRANSPARENT BY DESIGN</div><h2>How recognition works</h2><p className="modal-subtitle">A small, on-device model. A big step toward connection.</p><div className="about-copy"><p>MediaPipe tracks 21 landmarks on your hand. A lightweight ASL classifier estimates letters; handshape and motion rules recognize numbers and {everyday.length} everyday signs. Confidence is an estimate, not a guaranteed accuracy percentage.</p><p>Choose Alphabet, Numbers or Everyday signs beside the camera. Recognition is experimental: 24 static letters, basic motion for J and Z, numbers 0–9, and {everyday.length} everyday signs are supported, including Hello, Thank you, Yes, No, I love you, Please, Mom, Dad, Eat, Drink, Water and Help. It does not translate full ASL sentences, facial grammar, or Indian Sign Language.</p><p>On Windows, Python uses OpenCV and MediaPipe locally; TensorFlow Lite runs the classifier. The existing interface is preserved. Camera frames are never uploaded or stored.</p><h3>Learning references</h3><p>Hand photos: Strong ASL. Demonstration videos: AISA School and other credited ASL dictionaries. References are linked in each sign’s detail view.</p><h3>Open-source model</h3><p>ASL classifier weights by Muhib Mehdi, MIT licensed. <a href="https://github.com/Muhib-Mehdi/ASL-Recognition-System" target="_blank" rel="noreferrer">View source <ExternalLink size={13}/></a></p></div><button className="primary-button full-width" onClick={() => setModal(null)}>Got it <Check size={16}/></button>{isDesktop() && <button className="secondary-button full-width diagnostics-button" onClick={() => window.signbridgeDesktop.diagnostics()}>Open Python diagnostics</button>}</>}
    </section></div>}
  </div>;
}

function Toggle({ label, description, checked, onChange }) { return <div className="setting-row"><div><strong>{label}</strong><p>{description}</p></div><button className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}><span/></button></div>; }

createRoot(document.getElementById('root')).render(<App/>);
