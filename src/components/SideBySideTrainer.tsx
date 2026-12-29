import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  UserCheck,
  UtensilsCrossed,
  Video,
  X,
} from 'lucide-react';
import { DEFAULT_SCHOOL_DRAFT, SCENE_PRESETS } from '../data/presets';
import {
  createStudentRoster,
  updateStudentRoster,
  upsertSchoolProfile,
} from '../lib/firestoreService';
import {
  areFaceModelsReady,
  ensureFaceModelsLoaded,
  extractFaceDescriptor,
  indexRosterPhotosToLocal,
  matchFaceDescriptor,
} from '../lib/localFaceEngine';
import { extractMealFeatureVector, predictMealLocal } from '../lib/localMealEngine';
import {
  deleteFaceSample,
  deleteMealClass,
  deleteMealSample,
  exportLocalTrainingBundle,
  importLocalTrainingBundle,
  loadFaceSamples,
  loadMealClasses,
  loadMealSamples,
  saveFaceSample,
  saveMealClass,
  saveMealSample,
  updateFaceSampleMetadataForRoster,
} from '../lib/localStore';
import type {
  GradeGroup,
  InspectionStatus,
  LocalFaceSample,
  LocalMealClass,
  LocalMealPrediction,
  LocalMealSample,
  LocalSchoolMeta,
  LocalTrainingBundle,
  SchoolRecord,
  StudentGender,
  StudentRosterRecord,
} from '../types/poshan';

interface SideBySideTrainerProps {
  userUid: string | null;
  school: SchoolRecord | null;
  roster: StudentRosterRecord[];
  onRequireSignIn: () => void;
  onGoToRoster: () => void;
  onGoToStation: () => void;
  onTrainingChanged: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

async function compressThumb(source: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxW = 240;
      const scale = Math.min(1, maxW / (img.naturalWidth || 240));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 240) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 180) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve('');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let q = 0.65;
      let out = canvas.toDataURL('image/jpeg', q);
      while (out.length > 55000 && q > 0.25) {
        q -= 0.1;
        out = canvas.toDataURL('image/jpeg', q);
      }
      resolve(out.length <= 59500 ? out : '');
    };
    img.onerror = () => resolve('');
    img.src = source;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read uploaded image.'));
    reader.readAsDataURL(file);
  });
}

export function SideBySideTrainer({
  userUid,
  school,
  roster,
  onRequireSignIn,
  onGoToRoster,
  onGoToStation,
  onTrainingChanged,
  onNotify,
}: SideBySideTrainerProps) {
  // Shared local DB state
  const [faceSamples, setFaceSamples] = useState<LocalFaceSample[]>([]);
  const [mealClasses, setMealClasses] = useState<LocalMealClass[]>([]);
  const [mealSamples, setMealSamples] = useState<LocalMealSample[]>([]);
  const [loadingDb, setLoadingDb] = useState(true);

  // Model status
  const [faceModelReady, setFaceModelReady] = useState(areFaceModelsReady());
  const [faceModelBusy, setFaceModelBusy] = useState(false);
  const [faceModelStatus, setFaceModelStatus] = useState(
    areFaceModelsReady() ? 'Loaded (offline ready)' : 'Not loaded yet'
  );

  // School details inline editor
  const [showSchoolForm, setShowSchoolForm] = useState(false);
  const [schoolBusy, setSchoolBusy] = useState(false);
  const [schoolForm, setSchoolForm] = useState<LocalSchoolMeta>({
    name: school?.name || DEFAULT_SCHOOL_DRAFT.name,
    schoolCode: school?.schoolCode || DEFAULT_SCHOOL_DRAFT.schoolCode,
    district: school?.district || DEFAULT_SCHOOL_DRAFT.district,
    block: school?.block || DEFAULT_SCHOOL_DRAFT.block,
    deviceId: school?.deviceId || DEFAULT_SCHOOL_DRAFT.deviceId,
    enrolledPrimary: school?.enrolledPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
    enrolledUpperPrimary: school?.enrolledUpperPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
  });

  useEffect(() => {
    if (school) {
      setSchoolForm({
        name: school.name,
        schoolCode: school.schoolCode,
        district: school.district,
        block: school.block,
        deviceId: school.deviceId,
        enrolledPrimary: school.enrolledPrimary,
        enrolledUpperPrimary: school.enrolledUpperPrimary,
      });
    }
  }, [school]);

  // Panel 1: Student Face Training + Inline Student Details Form
  const [selectedRosterId, setSelectedRosterId] = useState<string>('');
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [studentFormBusy, setStudentFormBusy] = useState(false);
  const [stName, setStName] = useState('');
  const [stRoll, setStRoll] = useState('');
  const [stGender, setStGender] = useState<StudentGender>('Male');
  const [stAge, setStAge] = useState(9);
  const [stClass, setStClass] = useState('Class 4');
  const [stSection, setStSection] = useState('A');
  const [stGradeGroup, setStGradeGroup] = useState<GradeGroup>('PRIMARY');
  const [stGuardian, setStGuardian] = useState('');
  const [stPhotoUrl, setStPhotoUrl] = useState('');
  const stPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const [faceBusy, setFaceBusy] = useState(false);
  const [faceCamActive, setFaceCamActive] = useState(false);
  const faceVideoRef = useRef<HTMLVideoElement | null>(null);
  const faceStreamRef = useRef<MediaStream | null>(null);
  const faceUploadRef = useRef<HTMLInputElement | null>(null);
  const faceTestUploadRef = useRef<HTMLInputElement | null>(null);
  const [faceTestResult, setFaceTestResult] = useState<string>('');

  // Panel 2: Meal & Plate Training
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [newClassLabel, setNewClassLabel] = useState('');
  const [newClassFilled, setNewClassFilled] = useState(true);
  const [newClassStatus, setNewClassStatus] = useState<InspectionStatus>('PASS');
  const [showAddClass, setShowAddClass] = useState(false);
  const [mealBusy, setMealBusy] = useState(false);
  const [mealCamActive, setMealCamActive] = useState(false);
  const mealVideoRef = useRef<HTMLVideoElement | null>(null);
  const mealStreamRef = useRef<MediaStream | null>(null);
  const mealUploadRef = useRef<HTMLInputElement | null>(null);
  const mealTestUploadRef = useRef<HTMLInputElement | null>(null);
  const [mealTestPrediction, setMealTestPrediction] = useState<LocalMealPrediction | null>(null);

  const importRef = useRef<HTMLInputElement | null>(null);

  const refreshAll = async () => {
    const [faces, classes, meals] = await Promise.all([
      loadFaceSamples(),
      loadMealClasses(),
      loadMealSamples(),
    ]);
    setFaceSamples(faces);
    setMealClasses(classes);
    setMealSamples(meals);
    if (!selectedClassId && classes.length > 0) setSelectedClassId(classes[0].id);
    setLoadingDb(false);
    onTrainingChanged();
  };

  useEffect(() => {
    void refreshAll();
    return () => {
      faceStreamRef.current?.getTracks().forEach((t) => t.stop());
      mealStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!selectedRosterId && roster.length > 0) {
      setSelectedRosterId(roster[0].id);
    }
  }, [roster, selectedRosterId]);

  const faceSamplesByRoster = useMemo(() => {
    const map = new Map<string, LocalFaceSample[]>();
    for (const s of faceSamples) {
      const list = map.get(s.rosterId) || [];
      list.push(s);
      map.set(s.rosterId, list);
    }
    return map;
  }, [faceSamples]);

  const mealSamplesByClass = useMemo(() => {
    const map = new Map<string, LocalMealSample[]>();
    for (const s of mealSamples) {
      const list = map.get(s.classId) || [];
      list.push(s);
      map.set(s.classId, list);
    }
    return map;
  }, [mealSamples]);

  const selectedStudent = roster.find((r) => r.id === selectedRosterId) || null;
  const selectedStudentSamples = selectedStudent ? faceSamplesByRoster.get(selectedStudent.id) || [] : [];
  const selectedClass = mealClasses.find((c) => c.id === selectedClassId) || null;

  const openAddStudentForm = () => {
    setEditingStudentId(null);
    setStName('');
    setStRoll('');
    setStGender('Male');
    setStAge(9);
    setStClass('Class 4');
    setStSection('A');
    setStGradeGroup('PRIMARY');
    setStGuardian('');
    setStPhotoUrl('');
    setShowStudentForm(true);
  };

  const openEditStudentForm = (student: StudentRosterRecord) => {
    setEditingStudentId(student.id);
    setStName(student.studentName);
    setStRoll(student.rollNumber);
    setStGender(student.gender);
    setStAge(student.age);
    setStClass(student.className);
    setStSection(student.section);
    setStGradeGroup(student.gradeGroup);
    setStGuardian(student.guardianName);
    setStPhotoUrl(student.photoThumbUrl || '');
    setShowStudentForm(true);
  };

  const handleSaveSchoolDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setSchoolBusy(true);
    try {
      await upsertSchoolProfile(userUid, school, {
        name: schoolForm.name.trim() || DEFAULT_SCHOOL_DRAFT.name,
        schoolCode: schoolForm.schoolCode.trim() || DEFAULT_SCHOOL_DRAFT.schoolCode,
        district: schoolForm.district.trim() || DEFAULT_SCHOOL_DRAFT.district,
        block: schoolForm.block.trim() || DEFAULT_SCHOOL_DRAFT.block,
        deviceId: schoolForm.deviceId.trim() || DEFAULT_SCHOOL_DRAFT.deviceId,
        enrolledPrimary: Math.max(0, Number(schoolForm.enrolledPrimary) || 0),
        enrolledUpperPrimary: Math.max(0, Number(schoolForm.enrolledUpperPrimary) || 0),
      });
      setShowSchoolForm(false);
      onNotify('success', 'School details updated and linked to exported models.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save school details.');
    } finally {
      setSchoolBusy(false);
    }
  };

  const handleSaveStudentAndUpdateModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    const name = stName.trim();
    const roll = stRoll.trim();
    if (!name || !roll) {
      onNotify('info', 'Student name and roll number are required.');
      return;
    }
    setStudentFormBusy(true);
    try {
      const thumbUrl = stPhotoUrl ? await compressThumb(stPhotoUrl) : '';
      const payload = {
        studentName: name,
        rollNumber: roll,
        gender: stGender,
        age: Math.max(3, Math.min(22, Number(stAge) || 9)),
        className: stClass.trim() || 'Class 4',
        section: stSection.trim() || 'A',
        gradeGroup: stGradeGroup,
        guardianName: stGuardian.trim(),
        photoThumbUrl: thumbUrl,
      };

      let rosterId = editingStudentId || '';
      if (editingStudentId) {
        await updateStudentRoster(editingStudentId, payload);
      } else {
        rosterId = await createStudentRoster({ uid: userUid, school, data: payload });
      }

      const studentMeta = {
        gender: payload.gender,
        age: payload.age,
        className: payload.className,
        section: payload.section,
        gradeGroup: payload.gradeGroup,
        guardianName: payload.guardianName,
      };

      // Always keep existing local trained face vectors in sync with updated student details
      const syncedMetaCount = await updateFaceSampleMetadataForRoster(
        rosterId,
        payload.studentName,
        payload.rollNumber,
        studentMeta
      );

      // If a photo was provided, immediately extract its 128-D face descriptor to update the local model
      let trainedNewVector = false;
      let noFaceFound = false;
      if (stPhotoUrl && stPhotoUrl !== selectedStudent?.photoThumbUrl) {
        try {
          const extracted = await extractFaceDescriptor(stPhotoUrl);
          setFaceModelReady(true);
          setFaceModelStatus('Loaded (offline ready)');
          if (extracted.descriptor) {
            await saveFaceSample({
              id: `face-roster-${rosterId}`,
              rosterId,
              studentName: payload.studentName,
              rollNumber: payload.rollNumber,
              studentMeta,
              thumbUrl,
              descriptor: extracted.descriptor,
              source: 'roster',
              createdAt: new Date().toISOString(),
            });
            trainedNewVector = true;
          } else {
            noFaceFound = true;
          }
        } catch {
          noFaceFound = true;
        }
      }

      setSelectedRosterId(rosterId);
      setShowStudentForm(false);
      await refreshAll();

      const parts = [
        editingStudentId ? `Updated ${name}` : `Added ${name}`,
        trainedNewVector
          ? 'local face model updated'
          : syncedMetaCount > 0
          ? `synced ${syncedMetaCount} trained vector(s)`
          : '',
      ].filter(Boolean);
      if (noFaceFound) {
        onNotify('info', `${parts.join(' · ')} (no clear face detected in photo — try a front-facing shot).`);
      } else {
        onNotify('success', parts.join(' · '));
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save student details.');
    } finally {
      setStudentFormBusy(false);
    }
  };

  const handleLoadFaceModel = async () => {
    setFaceModelBusy(true);
    try {
      await ensureFaceModelsLoaded((msg) => setFaceModelStatus(msg));
      setFaceModelReady(true);
      setFaceModelStatus('Loaded (offline ready)');
      onNotify('success', 'Local 128-D face recognition model ready (0 API quota).');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load face models.';
      setFaceModelStatus(msg);
      onNotify('error', msg);
    } finally {
      setFaceModelBusy(false);
    }
  };

  const handleIndexAllRoster = async () => {
    if (roster.length === 0) {
      openAddStudentForm();
      return;
    }
    setFaceBusy(true);
    try {
      const res = await indexRosterPhotosToLocal(roster, faceSamples, (done, total, msg) => {
        setFaceModelStatus(`${msg} (${done}/${total})`);
      });
      setFaceModelReady(true);
      setFaceModelStatus('Loaded (offline ready)');
      await refreshAll();
      onNotify(
        res.added.length > 0 ? 'success' : 'info',
        `Indexed ${res.added.length} student face(s) locally${res.failed > 0 ? ` · ${res.failed} had no clear face detected` : ''}.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Roster indexing failed.');
    } finally {
      setFaceBusy(false);
    }
  };

  const stopCam = (which: 'face' | 'meal') => {
    if (which === 'face') {
      faceStreamRef.current?.getTracks().forEach((t) => t.stop());
      faceStreamRef.current = null;
      setFaceCamActive(false);
    } else {
      mealStreamRef.current?.getTracks().forEach((t) => t.stop());
      mealStreamRef.current = null;
      setMealCamActive(false);
    }
  };

  const startCam = async (which: 'face' | 'meal') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('error', 'Camera unavailable in this browser. Upload photos instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: which === 'face' ? 'user' : 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (which === 'face') {
        faceStreamRef.current = stream;
        setFaceCamActive(true);
        requestAnimationFrame(() => {
          if (faceVideoRef.current) {
            faceVideoRef.current.srcObject = stream;
            void faceVideoRef.current.play();
          }
        });
      } else {
        mealStreamRef.current = stream;
        setMealCamActive(true);
        requestAnimationFrame(() => {
          if (mealVideoRef.current) {
            mealVideoRef.current.srcObject = stream;
            void mealVideoRef.current.play();
          }
        });
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Camera permission denied.');
    }
  };

  const snapFromVideo = (video: HTMLVideoElement | null): string | null => {
    if (!video || !video.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  };

  const trainFaceFromDataUrl = async (dataUrl: string, sourceType: 'camera' | 'upload') => {
    if (!selectedStudent) {
      onNotify('info', 'Select or add an enrolled student first.');
      return;
    }
    setFaceBusy(true);
    try {
      const extracted = await extractFaceDescriptor(dataUrl);
      setFaceModelReady(true);
      setFaceModelStatus('Loaded (offline ready)');
      if (!extracted.descriptor) {
        onNotify('error', 'No clear face detected in that photo. Use a front-facing, well-lit image.');
        return;
      }
      const thumbUrl = await compressThumb(dataUrl);
      const sample: LocalFaceSample = {
        id: `face-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rosterId: selectedStudent.id,
        studentName: selectedStudent.studentName,
        rollNumber: selectedStudent.rollNumber,
        studentMeta: {
          gender: selectedStudent.gender,
          age: selectedStudent.age,
          className: selectedStudent.className,
          section: selectedStudent.section,
          gradeGroup: selectedStudent.gradeGroup,
          guardianName: selectedStudent.guardianName,
        },
        thumbUrl,
        descriptor: extracted.descriptor,
        source: sourceType,
        createdAt: new Date().toISOString(),
      };
      await saveFaceSample(sample);
      await refreshAll();
      onNotify('success', `Saved face angle for ${selectedStudent.studentName} (${extracted.facesDetected} face detected).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Face training failed.');
    } finally {
      setFaceBusy(false);
    }
  };

  const handleFaceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 6);
    e.target.value = '';
    for (const file of files) {
      const url = await readFileAsDataUrl(file);
      await trainFaceFromDataUrl(url, 'upload');
    }
  };

  const handleFaceTestUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFaceBusy(true);
    try {
      const url = await readFileAsDataUrl(file);
      const extracted = await extractFaceDescriptor(url);
      setFaceModelReady(true);
      if (!extracted.descriptor) {
        setFaceTestResult('No face detected in test photo.');
        return;
      }
      const match = matchFaceDescriptor(extracted.descriptor, faceSamples, roster);
      setFaceTestResult(
        match.rosterId
          ? `Match: ${match.studentName} (${match.confidence}% · distance ${match.distance})`
          : match.reason
      );
    } catch (err) {
      setFaceTestResult(err instanceof Error ? err.message : 'Test failed.');
    } finally {
      setFaceBusy(false);
    }
  };

  const handleAddMealClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newClassLabel.trim();
    if (!label) return;
    const cls: LocalMealClass = {
      id: `cls-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label,
      isFilledPlate: newClassFilled,
      status: newClassStatus,
      createdAt: new Date().toISOString(),
    };
    await saveMealClass(cls);
    setNewClassLabel('');
    setShowAddClass(false);
    setSelectedClassId(cls.id);
    await refreshAll();
    onNotify('success', `Added meal class "${label}".`);
  };

  const trainMealFromDataUrl = async (dataUrl: string) => {
    if (!selectedClass) {
      onNotify('info', 'Select a meal class first.');
      return;
    }
    setMealBusy(true);
    try {
      const vector = await extractMealFeatureVector(dataUrl);
      const thumbUrl = await compressThumb(dataUrl);
      const sample: LocalMealSample = {
        id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        classId: selectedClass.id,
        classLabel: selectedClass.label,
        thumbUrl,
        vector,
        createdAt: new Date().toISOString(),
      };
      await saveMealSample(sample);
      await refreshAll();
      onNotify('success', `Added sample to "${selectedClass.label}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not train meal sample.');
    } finally {
      setMealBusy(false);
    }
  };

  const handleMealFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 8);
    e.target.value = '';
    for (const file of files) {
      const url = await readFileAsDataUrl(file);
      await trainMealFromDataUrl(url);
    }
  };

  const handleMealTestUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMealBusy(true);
    try {
      const url = await readFileAsDataUrl(file);
      const pred = await predictMealLocal(url, mealClasses, mealSamples);
      setMealTestPrediction(pred);
      if (!pred) onNotify('info', 'Add at least 1 photo sample to a meal class first.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Prediction failed.');
    } finally {
      setMealBusy(false);
    }
  };

  const handleExport = async () => {
    const bundle = await exportLocalTrainingBundle(schoolForm);
    const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `poshandrishti-model-${schoolForm.schoolCode || 'school'}-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('success', 'Exported local face & meal model with school and student details.');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = JSON.parse(text) as LocalTrainingBundle;
      const stats = await importLocalTrainingBundle(bundle);
      if (stats.schoolMeta) {
        setSchoolForm(stats.schoolMeta);
        if (userUid) {
          await upsertSchoolProfile(userUid, school, stats.schoolMeta);
        }
      }
      await refreshAll();
      onNotify(
        'success',
        `Imported ${stats.faces} face vector(s), ${stats.classes} meal class(es), ${stats.meals} meal sample(s)${stats.schoolMeta ? ` · school "${stats.schoolMeta.name}"` : ''}.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to import training file.');
    }
  };

  const trainedStudentCount = useMemo(
    () => new Set(faceSamples.map((s) => s.rosterId)).size,
    [faceSamples]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            100% Free Offline Models · Zero API Quota · Includes School &amp; Student Details
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            Side-by-Side Model Training Studio
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input ref={importRef} type="file" accept="application/json" onChange={handleImport} className="hidden" />
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Model
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Model
          </button>
          <button
            type="button"
            onClick={onGoToStation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Cpu className="w-3.5 h-3.5" />
            Open Live Station
          </button>
        </div>
      </div>

      {/* School Details & Model Profile Card */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {schoolForm.name}{' '}
                <span className="font-mono text-slate-500 font-normal">({schoolForm.schoolCode})</span>
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {schoolForm.district} · Block {schoolForm.block} · Device{' '}
                <span className="font-mono">{schoolForm.deviceId}</span> · Enrolled{' '}
                <span className="font-mono tabular-nums">
                  {schoolForm.enrolledPrimary + schoolForm.enrolledUpperPrimary}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSchoolForm((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Pencil className="w-3 h-3" />
            {showSchoolForm ? 'Close' : 'Edit School Details'}
          </button>
        </div>

        {showSchoolForm && (
          <form onSubmit={handleSaveSchoolDetails} className="p-5 bg-slate-50/70 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">School Name</label>
                <input
                  type="text"
                  required
                  value={schoolForm.name}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">UDISE / School Code</label>
                <input
                  type="text"
                  required
                  value={schoolForm.schoolCode}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, schoolCode: e.target.value }))}
                  className="w-full text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">District</label>
                <input
                  type="text"
                  value={schoolForm.district}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, district: e.target.value }))}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Block</label>
                <input
                  type="text"
                  value={schoolForm.block}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, block: e.target.value }))}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Device ID</label>
                <input
                  type="text"
                  value={schoolForm.deviceId}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, deviceId: e.target.value }))}
                  className="w-full text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Primary (1–5)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={schoolForm.enrolledPrimary}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, enrolledPrimary: Number(e.target.value) }))}
                  className="w-full text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Upper (6–8)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={schoolForm.enrolledUpperPrimary}
                  onChange={(e) => setSchoolForm((f) => ({ ...f, enrolledUpperPrimary: Number(e.target.value) }))}
                  className="w-full text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSchoolForm(false)}
                className="px-3 py-1.5 text-xs text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={schoolBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                {schoolBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                Save School &amp; Update Model
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Status Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-x divide-y lg:divide-y-0 divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Face Engine Status</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-1.5">
            {faceModelReady ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <Cpu className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="truncate">{faceModelStatus}</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Students Trained (1)</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-teal-800 mt-0.5">
            {trainedStudentCount}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">{faceSamples.length} face sample(s)</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Meal Classes (2)</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {mealClasses.length}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">{mealSamples.length} dish photo(s)</div>
        </div>
        <div className="p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-slate-500">API Quota Usage</div>
            <div className="text-2xl font-mono font-semibold tabular-nums text-emerald-700 mt-0.5">
              0
            </div>
            <div className="text-[11px] text-slate-500">Runs fully locally</div>
          </div>
          {!faceModelReady && (
            <button
              type="button"
              disabled={faceModelBusy}
              onClick={handleLoadFaceModel}
              className="px-3 py-1.5 text-[11px] font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {faceModelBusy ? 'Loading...' : 'Load Model'}
            </button>
          )}
        </div>
      </div>

      {/* SIDE-BY-SIDE 1 & 2 TRAINING WORKBENCH */}
      {loadingDb ? (
        <div className="p-10 text-center text-xs text-slate-500 bg-white border border-slate-200 rounded-lg">
          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-slate-400" />
          Loading local training datasets...
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          {/* PANEL 1: STUDENT FACE TRAINING + INLINE STUDENT DETAILS */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-teal-700" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    1. Student Details &amp; Face Model (128-D)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Add/edit student details here to auto-update their face vectors
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={openAddStudentForm}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Add Student
                </button>
                <button
                  type="button"
                  disabled={faceBusy || roster.length === 0}
                  onClick={handleIndexAllRoster}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {faceBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  Index Roster
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Inline Add / Edit Student Details Form */}
              {showStudentForm && (
                <form
                  onSubmit={handleSaveStudentAndUpdateModel}
                  className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900">
                      {editingStudentId ? 'Edit Student Details & Sync Model' : 'Add Student & Train Model'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowStudentForm(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      required
                      placeholder="Student full name"
                      value={stName}
                      onChange={(e) => setStName(e.target.value)}
                      className="sm:col-span-2 text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Roll No."
                      value={stRoll}
                      onChange={(e) => setStRoll(e.target.value)}
                      className="text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <select
                      value={stGender}
                      onChange={(e) => setStGender(e.target.value as StudentGender)}
                      className="text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                    <input
                      type="number"
                      min={3}
                      max={22}
                      value={stAge}
                      onChange={(e) => setStAge(Number(e.target.value))}
                      placeholder="Age"
                      className="text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      value={stClass}
                      onChange={(e) => setStClass(e.target.value)}
                      placeholder="Class 4"
                      className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      value={stSection}
                      onChange={(e) => setStSection(e.target.value)}
                      placeholder="Sec A"
                      className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={stGradeGroup}
                      onChange={(e) => setStGradeGroup(e.target.value as GradeGroup)}
                      className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    >
                      <option value="PRIMARY">Primary (Classes 1–5)</option>
                      <option value="UPPER_PRIMARY">Upper Primary (Classes 6–8)</option>
                    </select>
                    <input
                      type="text"
                      value={stGuardian}
                      onChange={(e) => setStGuardian(e.target.value)}
                      placeholder="Parent / Guardian name (optional)"
                      className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      {stPhotoUrl && (
                        <img
                          src={stPhotoUrl}
                          alt="Student preview"
                          className="w-9 h-9 rounded object-cover border border-slate-300"
                        />
                      )}
                      <input
                        ref={stPhotoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) setStPhotoUrl(await readFileAsDataUrl(f));
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => stPhotoInputRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        {stPhotoUrl ? 'Change Photo' : 'Upload Face Photo'}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={studentFormBusy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                    >
                      {studentFormBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                      {editingStudentId ? 'Update Student & Model' : 'Save Student & Train'}
                    </button>
                  </div>
                </form>
              )}

              {roster.length === 0 ? (
                <div className="p-6 text-center border border-dashed border-slate-300 rounded-md space-y-2">
                  <p className="text-xs font-medium text-slate-800">No students enrolled in roster yet</p>
                  <p className="text-[11px] text-slate-500">
                    Click <strong>Add Student</strong> above or manage records in the Enrolled Roster.
                  </p>
                  <div className="flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={openAddStudentForm}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer"
                    >
                      Add First Student
                    </button>
                    <button
                      type="button"
                      onClick={onGoToRoster}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      Open Roster
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Select student + quick Edit button */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      Select Student to Train
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedRosterId}
                        onChange={(e) => setSelectedRosterId(e.target.value)}
                        className="flex-1 min-w-0 text-xs border border-slate-300 rounded-md px-3 py-2 bg-white"
                      >
                        {roster.map((r) => {
                          const count = faceSamplesByRoster.get(r.id)?.length || 0;
                          return (
                            <option key={r.id} value={r.id}>
                              {r.studentName} · Roll {r.rollNumber} ({r.className}-{r.section}) — {count} sample(s)
                            </option>
                          );
                        })}
                      </select>
                      {selectedStudent && (
                        <button
                          type="button"
                          onClick={() => openEditStudentForm(selectedStudent)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer shrink-0"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Camera Preview if active */}
                  {faceCamActive && (
                    <div className="space-y-2">
                      <div className="relative aspect-[4/3] bg-slate-900 rounded-md overflow-hidden">
                        <video ref={faceVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={faceBusy}
                          onClick={() => {
                            const snap = snapFromVideo(faceVideoRef.current);
                            if (snap) void trainFaceFromDataUrl(snap, 'camera');
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Capture &amp; Add Face
                        </button>
                        <button
                          type="button"
                          onClick={() => stopCam('face')}
                          className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
                        >
                          Stop
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Capture / Upload actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {!faceCamActive && (
                      <button
                        type="button"
                        onClick={() => void startCam('face')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Open Webcam
                      </button>
                    )}
                    <input
                      ref={faceUploadRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={handleFaceFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={faceBusy}
                      onClick={() => faceUploadRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Photos
                    </button>
                    <input
                      ref={faceTestUploadRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleFaceTestUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={faceBusy || faceSamples.length === 0}
                      onClick={() => faceTestUploadRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
                    >
                      Test Match
                    </button>
                  </div>

                  {faceTestResult && (
                    <div className="px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-800 font-mono">
                      {faceTestResult}
                    </div>
                  )}

                  {/* Selected student's trained thumbnails */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">
                        Trained Angles · {selectedStudent?.studentName}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {selectedStudentSamples.length} vector(s)
                      </span>
                    </div>
                    {selectedStudentSamples.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        No local face vector yet. Click <strong>Index Roster</strong>, open webcam, or upload 2–3 clear photos.
                      </p>
                    ) : (
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                        {selectedStudentSamples.map((s) => (
                          <div
                            key={s.id}
                            className="relative group aspect-square rounded-md overflow-hidden bg-slate-100 border border-slate-200"
                          >
                            {s.thumbUrl && (
                              <img
                                src={s.thumbUrl}
                                alt={s.studentName}
                                className="w-full h-full object-cover"
                              />
                            )}
                            <button
                              type="button"
                              aria-label="Remove face sample"
                              onClick={async () => {
                                await deleteFaceSample(s.id);
                                await refreshAll();
                              }}
                              className="absolute top-1 right-1 p-0.5 rounded bg-slate-900/75 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>

          {/* PANEL 2: CUSTOM MEAL & PLATE CLASSIFIER TRAINING */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="w-4 h-4 text-teal-700" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    2. Meal &amp; Plate Classifier Training (Local)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Train dish quality &amp; filled vs empty plates using your own photos
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddClass((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded hover:bg-slate-200 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                New Class
              </button>
            </div>

            <div className="p-5 space-y-4">
              {showAddClass && (
                <form
                  onSubmit={handleAddMealClass}
                  className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={newClassLabel}
                      onChange={(e) => setNewClassLabel(e.target.value)}
                      placeholder="e.g., Khichdi Full Plate"
                      className="sm:col-span-2 text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    />
                    <select
                      value={newClassStatus}
                      onChange={(e) => setNewClassStatus(e.target.value as InspectionStatus)}
                      className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                    >
                      <option value="PASS">Status: PASS</option>
                      <option value="WARNING">Status: WARNING</option>
                      <option value="CRITICAL">Status: CRITICAL</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newClassFilled}
                        onChange={(e) => setNewClassFilled(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      Counts as filled plate
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddClass(false)}
                        className="px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-3 py-1 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer"
                      >
                        Add Class
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Class selector list */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {mealClasses.map((cls) => {
                  const samples = mealSamplesByClass.get(cls.id) || [];
                  const active = selectedClassId === cls.id;
                  return (
                    <div
                      key={cls.id}
                      onClick={() => setSelectedClassId(cls.id)}
                      className={`p-2.5 rounded-md border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-teal-50 border-teal-600 text-teal-950'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{cls.label}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {cls.status} · {samples.length} sample(s)
                        </div>
                      </div>
                      {mealClasses.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Delete class ${cls.label}`}
                          onClick={async (e) => {
                            e.stopPropagation();
                            await deleteMealClass(cls.id);
                            if (selectedClassId === cls.id) {
                              const remaining = mealClasses.filter((c) => c.id !== cls.id);
                              setSelectedClassId(remaining[0]?.id || '');
                            }
                            await refreshAll();
                          }}
                          className="p-1 text-slate-400 hover:text-red-700 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Camera preview if active */}
              {mealCamActive && (
                <div className="space-y-2">
                  <div className="relative aspect-[4/3] bg-slate-900 rounded-md overflow-hidden">
                    <video ref={mealVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={mealBusy || !selectedClass}
                      onClick={() => {
                        const snap = snapFromVideo(mealVideoRef.current);
                        if (snap) void trainMealFromDataUrl(snap);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Add Frame to &ldquo;{selectedClass?.label}&rdquo;
                    </button>
                    <button
                      type="button"
                      onClick={() => stopCam('meal')}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
                    >
                      Stop
                    </button>
                  </div>
                </div>
              )}

              {/* Actions for selected meal class */}
              <div className="flex flex-wrap items-center gap-2">
                {!mealCamActive && (
                  <button
                    type="button"
                    disabled={!selectedClass}
                    onClick={() => void startCam('meal')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" />
                    Open Webcam
                  </button>
                )}
                <input
                  ref={mealUploadRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleMealFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={mealBusy || !selectedClass}
                  onClick={() => mealUploadRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Photos
                </button>
                <button
                  type="button"
                  disabled={mealBusy || !selectedClass}
                  onClick={() => void trainMealFromDataUrl(SCENE_PRESETS[0].imageUrl)}
                  className="px-2.5 py-2 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  + Clean Preset
                </button>
                <button
                  type="button"
                  disabled={mealBusy || !selectedClass}
                  onClick={() => void trainMealFromDataUrl(SCENE_PRESETS[1].imageUrl)}
                  className="px-2.5 py-2 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  + Flagged Preset
                </button>
                <input
                  ref={mealTestUploadRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleMealTestUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={mealBusy || mealSamples.length === 0}
                  onClick={() => mealTestUploadRef.current?.click()}
                  className="px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
                >
                  Test Photo
                </button>
              </div>

              {mealTestPrediction && (
                <div className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">
                      Prediction: {mealTestPrediction.label}
                    </span>
                    <span className="font-mono font-semibold text-teal-800 tabular-nums">
                      {mealTestPrediction.confidence}%
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {mealTestPrediction.scores.slice(0, 4).map((sc) => (
                      <div key={sc.classId} className="space-y-0.5">
                        <div className="flex justify-between text-[11px] text-slate-600">
                          <span className="truncate">{sc.label}</span>
                          <span className="font-mono tabular-nums">{sc.score}%</span>
                        </div>
                        <div className="h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                          <div style={{ width: `${sc.score}%` }} className="h-full bg-teal-700" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Thumbnails for selected class */}
              {selectedClass && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      Samples · {selectedClass.label}
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {(mealSamplesByClass.get(selectedClass.id) || []).length} photo(s)
                    </span>
                  </div>
                  {(mealSamplesByClass.get(selectedClass.id) || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      Add 2+ example photos for this class so the local classifier can learn its appearance.
                    </p>
                  ) : (
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                      {(mealSamplesByClass.get(selectedClass.id) || []).map((m) => (
                        <div
                          key={m.id}
                          className="relative group aspect-square rounded-md overflow-hidden bg-slate-100 border border-slate-200"
                        >
                          {m.thumbUrl && (
                            <img src={m.thumbUrl} alt={m.classLabel} className="w-full h-full object-cover" />
                          )}
                          <button
                            type="button"
                            aria-label="Remove meal sample"
                            onClick={async () => {
                              await deleteMealSample(m.id);
                              await refreshAll();
                            }}
                            className="absolute top-1 right-1 p-0.5 rounded bg-slate-900/75 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
