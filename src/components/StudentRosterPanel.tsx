import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Loader2,
  Pencil,
  Save,
  Search,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import {
  createStudentRoster,
  deleteStudentRoster,
  updateStudentRoster,
} from '../lib/firestoreService';
import type { GradeGroup, SchoolRecord, StudentGender, StudentRosterRecord } from '../types/poshan';

interface StudentRosterPanelProps {
  userUid: string | null;
  school: SchoolRecord | null;
  roster: StudentRosterRecord[];
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

async function compressFacePhoto(source: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxWidth = 240;
      const scale = Math.min(1, maxWidth / (img.naturalWidth || 240));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 240) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 240) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not initialize image compressor.'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let q = 0.68;
      let dataUrl = canvas.toDataURL('image/jpeg', q);
      while (dataUrl.length > 52000 && q > 0.25) {
        q -= 0.1;
        dataUrl = canvas.toDataURL('image/jpeg', q);
      }
      resolve(dataUrl.length <= 59500 ? dataUrl : '');
    };
    img.onerror = () => reject(new Error('Could not process student face photo.'));
    img.src = source;
  });
}

export function StudentRosterPanel({
  userUid,
  school,
  roster,
  onRequireSignIn,
  onNotify,
}: StudentRosterPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studentName, setStudentName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [gender, setGender] = useState<StudentGender>('Male');
  const [age, setAge] = useState(9);
  const [className, setClassName] = useState('Class 4');
  const [section, setSection] = useState('A');
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>('PRIMARY');
  const [guardianName, setGuardianName] = useState('');
  const [photoThumbUrl, setPhotoThumbUrl] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const resetForm = () => {
    setEditingId(null);
    setStudentName('');
    setRollNumber('');
    setGender('Male');
    setAge(9);
    setClassName('Class 4');
    setSection('A');
    setGradeGroup('PRIMARY');
    setGuardianName('');
    setPhotoThumbUrl('');
    setCameraError(null);
    stopCamera();
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera not available in this browser. Upload a clear face photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Unable to open camera.');
    }
  };

  const captureFace = async () => {
    const v = videoRef.current;
    if (!v) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth || 640;
    canvas.height = v.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCamera();
    try {
      const thumb = await compressFacePhoto(dataUrl);
      setPhotoThumbUrl(thumb);
      onNotify('info', 'Face photo captured for enrollment.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Photo compression failed.');
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const thumb = await compressFacePhoto(typeof reader.result === 'string' ? reader.result : '');
        setPhotoThumbUrl(thumb);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Could not process image.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleEdit = (rec: StudentRosterRecord) => {
    stopCamera();
    setEditingId(rec.id);
    setStudentName(rec.studentName);
    setRollNumber(rec.rollNumber);
    setGender(rec.gender);
    setAge(rec.age);
    setClassName(rec.className);
    setSection(rec.section);
    setGradeGroup(rec.gradeGroup);
    setGuardianName(rec.guardianName);
    setPhotoThumbUrl(rec.photoThumbUrl);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    if (!studentName.trim() || !rollNumber.trim()) {
      onNotify('error', 'Student name and roll number are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        studentName: studentName.trim(),
        rollNumber: rollNumber.trim(),
        gender,
        age,
        className: className.trim() || 'Class 4',
        section: section.trim().toUpperCase() || 'A',
        gradeGroup,
        guardianName: guardianName.trim(),
        photoThumbUrl,
      };
      if (editingId) {
        await updateStudentRoster(editingId, payload);
        onNotify('success', `Updated enrolled profile for ${payload.studentName}.`);
      } else {
        await createStudentRoster({ uid: userUid, school, data: payload });
        onNotify('success', `Enrolled ${payload.studentName} for live face recognition.`);
      }
      resetForm();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save student profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rec: StudentRosterRecord) => {
    try {
      await deleteStudentRoster(rec.id);
      if (editingId === rec.id) resetForm();
      onNotify('info', `Removed ${rec.studentName} from roster.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not delete profile.');
    }
  };

  const filtered = roster.filter((r) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.studentName.toLowerCase().includes(q) ||
      r.rollNumber.toLowerCase().includes(q) ||
      r.className.toLowerCase().includes(q) ||
      r.section.toLowerCase().includes(q) ||
      r.gender.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <section ref={formRef} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Update Enrolled Student' : 'Enroll Student Face Profile'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enrolled photos &amp; details (Name, Roll No., Gender, Class, Section, Guardian) are auto-fetched when Live Auto-Detect recognizes the student.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}
        </div>

        <form onSubmit={handleSave} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Reference Face Capture */}
          <div className="lg:col-span-4 space-y-3">
            <div className="relative bg-slate-900 rounded-md overflow-hidden aspect-square max-h-[260px] w-full flex items-center justify-center border border-slate-200">
              {cameraActive ? (
                <>
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={captureFace}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Capture Face
                  </button>
                </>
              ) : photoThumbUrl ? (
                <>
                  <img
                    src={photoThumbUrl}
                    alt={studentName || 'Student reference face'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoThumbUrl('')}
                    aria-label="Clear face photo"
                    className="absolute top-2 right-2 p-1 bg-slate-900/75 text-white rounded hover:bg-slate-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <div className="text-center text-slate-300 p-4">
                  <UserRound className="w-8 h-8 mx-auto mb-2 text-slate-500" />
                  <p className="text-xs font-medium">Reference face photo</p>
                  <p className="text-[11px] text-slate-400 mt-1">Clear front view works best</p>
                </div>
              )}
            </div>

            {cameraError && <p className="text-[11px] text-red-700">{cameraError}</p>}

            <div className="flex items-center gap-2">
              {cameraActive ? (
                <button type="button" onClick={stopCamera} className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                  Close Camera
                </button>
              ) : (
                <button type="button" onClick={startCamera} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                  <Video className="w-3.5 h-3.5" />
                  Use Camera
                </button>
              )}
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload Photo
              </button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} className="hidden" />
            </div>
          </div>

          {/* Full Student Master Fields */}
          <div className="lg:col-span-8 flex flex-col justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Student Full Name <span className="text-red-600">*</span></label>
                <input type="text" required maxLength={100} value={studentName} onChange={(e) => setStudentName(e.target.value)} placeholder="e.g. Aarav Kumar" className="w-full text-sm border border-slate-300 rounded-md px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Roll Number <span className="text-red-600">*</span></label>
                <input type="text" required maxLength={32} value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} placeholder="e.g. 14" className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                <select value={gender} onChange={(e) => setGender(e.target.value as StudentGender)} className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white">
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Age</label>
                <input type="number" min={3} max={25} value={age} onChange={(e) => setAge(Number(e.target.value))} className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Grade Group</label>
                <select value={gradeGroup} onChange={(e) => setGradeGroup(e.target.value as GradeGroup)} className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white">
                  <option value="PRIMARY">Primary (1–5)</option>
                  <option value="UPPER_PRIMARY">Upper Primary (6–8)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Class</label>
                <input type="text" required maxLength={32} value={className} onChange={(e) => setClassName(e.target.value)} placeholder="e.g. Class 4" className="w-full text-sm border border-slate-300 rounded-md px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Section</label>
                <input type="text" required maxLength={16} value={section} onChange={(e) => setSection(e.target.value)} placeholder="e.g. A" className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Parent / Guardian</label>
                <input type="text" maxLength={100} value={guardianName} onChange={(e) => setGuardianName(e.target.value)} placeholder="e.g. Rajesh Kumar" className="w-full text-sm border border-slate-300 rounded-md px-3 py-2" />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Up to 12 enrolled reference faces are compared live during each scan.
              </span>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editingId ? <Save className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                {editingId ? 'Update Student' : 'Enroll Student'}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Roster Search & Directory */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Enrolled Student Directory ({roster.length})
          </h2>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, roll, class..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {!userUid ? (
          <div className="p-10 text-center space-y-3">
            <UserRound className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">Sign in to manage enrolled students</p>
            <button type="button" onClick={onRequireSignIn} className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer">
              Sign in with Google
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <UserRound className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">No students enrolled yet</p>
            <p className="text-xs text-slate-500">
              Enroll students above with their photo so Live Auto-Detect can instantly fetch their Name, Roll No., Gender, Class, and Section.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filtered.map((rec) => (
              <div key={rec.id} className="p-4 flex items-center gap-4 hover:bg-slate-50/70">
                <div className="w-14 h-14 rounded-md overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                  {rec.photoThumbUrl ? (
                    <img src={rec.photoThumbUrl} alt={rec.studentName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <UserRound className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm">
                    <span className="font-semibold text-slate-900">{rec.studentName}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-xs font-mono text-slate-700">Roll {rec.rollNumber}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    {rec.gender} · Age {rec.age} · {rec.className} - Sec {rec.section}
                    {rec.guardianName ? ` · Guardian: ${rec.guardianName}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" onClick={() => handleEdit(rec)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer">
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                  <button type="button" aria-label={`Delete ${rec.studentName}`} onClick={() => handleDelete(rec)} className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
