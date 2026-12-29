import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  Pencil,
  Save,
  ScanSearch,
  Search,
  Trash2,
  Upload,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import { SCENE_PRESETS } from '../data/presets';
import {
  createStudentMealRecord,
  deleteStudentMealRecord,
  formatTimestamp,
  getTodayDateKey,
  updateStudentMealRecord,
} from '../lib/firestoreService';
import type { GradeGroup, SchoolRecord, StudentGender, StudentMealRecord } from '../types/poshan';

interface StudentPlateCaptureProps {
  userUid: string | null;
  school: SchoolRecord | null;
  records: StudentMealRecord[];
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const SAMPLE_STUDENT_IMAGE = SCENE_PRESETS[2].imageUrl;

// Compress photo to a crisp compact JPEG thumbnail (<= 55 KB) so it saves reliably inside Firestore.
async function compressImageToThumbnail(source: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxWidth = 280;
      const scale = Math.min(1, maxWidth / (img.naturalWidth || 280));
      const w = Math.max(1, Math.round((img.naturalWidth || 280) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 210) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not initialize image compressor.'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);

      let quality = 0.68;
      let dataUrl = canvas.toDataURL('image/jpeg', quality);
      while (dataUrl.length > 56000 && quality > 0.25) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      if (dataUrl.length > 59000) {
        // Resize tighter if image is very noisy
        canvas.width = Math.round(w * 0.72);
        canvas.height = Math.round(h * 0.72);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL('image/jpeg', 0.45);
      }
      resolve(dataUrl.length <= 59500 ? dataUrl : '');
    };
    img.onerror = () => reject(new Error('Could not process selected photo.'));
    img.src = source;
  });
}

async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Unable to load image.');
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

export function StudentPlateCapture({
  userUid,
  school,
  records,
  onRequireSignIn,
  onNotify,
}: StudentPlateCaptureProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rosterId, setRosterId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [gender, setGender] = useState<StudentGender>('Male');
  const [age, setAge] = useState(9);
  const [className, setClassName] = useState('Class 4');
  const [section, setSection] = useState('A');
  const [guardianName, setGuardianName] = useState('');
  const [matchedConfidence, setMatchedConfidence] = useState(0);
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>('PRIMARY');
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [mealItemsText, setMealItemsText] = useState('Rice, Yellow Dal, Vegetable Sabzi');
  const [hasFilledPlate, setHasFilledPlate] = useState(true);
  const [visionVerified, setVisionVerified] = useState(false);
  const [visionNote, setVisionNote] = useState('');
  const [notes, setNotes] = useState('');

  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string>('');
  const [photoThumbUrl, setPhotoThumbUrl] = useState<string>('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'ALL' | GradeGroup>('ALL');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const resetForm = () => {
    setEditingId(null);
    setRosterId('');
    setStudentName('');
    setRollNumber('');
    setGender('Male');
    setAge(9);
    setClassName('Class 4');
    setSection('A');
    setGuardianName('');
    setMatchedConfidence(0);
    setGradeGroup('PRIMARY');
    setDateKey(getTodayDateKey());
    setMealItemsText('Rice, Yellow Dal, Vegetable Sabzi');
    setHasFilledPlate(true);
    setVisionVerified(false);
    setVisionNote('');
    setNotes('');
    setPhotoPreviewUrl('');
    setPhotoThumbUrl('');
    setCameraError(null);
    stopCamera();
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Upload a photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 960 }, height: { ideal: 720 } },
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
      setCameraError(
        err instanceof Error
          ? `Could not access camera (${err.message}). Use Upload Photo or Sample instead.`
          : 'Could not access camera.'
      );
    }
  };

  const handleCaptureSnapshot = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 800;
    canvas.height = video.videoHeight || 600;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const fullDataUrl = canvas.toDataURL('image/jpeg', 0.86);
    stopCamera();
    try {
      const thumb = await compressImageToThumbnail(fullDataUrl);
      setPhotoPreviewUrl(fullDataUrl);
      setPhotoThumbUrl(thumb);
      setVisionVerified(false);
      setVisionNote('');
      onNotify('info', 'Student photo captured. Click Verify Plate with Vision or save directly.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to compress snapshot.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCameraError('Please upload a JPEG, PNG, or WebP photo.');
      return;
    }
    stopCamera();
    setCameraError(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const fullDataUrl = typeof reader.result === 'string' ? reader.result : '';
      try {
        const thumb = await compressImageToThumbnail(fullDataUrl);
        setPhotoPreviewUrl(fullDataUrl);
        setPhotoThumbUrl(thumb);
        setVisionVerified(false);
        setVisionNote('');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Failed to process photo.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUseSample = async () => {
    stopCamera();
    setCameraError(null);
    try {
      const dataUrl = await urlToDataUrl(SAMPLE_STUDENT_IMAGE);
      const thumb = await compressImageToThumbnail(dataUrl);
      setPhotoPreviewUrl(dataUrl);
      setPhotoThumbUrl(thumb);
      setVisionVerified(false);
      setVisionNote('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load sample image.');
    }
  };

  const handleVerifyWithVision = async () => {
    const imageToInspect = photoPreviewUrl || photoThumbUrl;
    if (!imageToInspect) {
      onNotify('error', 'Capture or upload a student plate photo first.');
      return;
    }
    setIsVerifying(true);
    try {
      const base64 = imageToInspect.startsWith('data:')
        ? imageToInspect
        : await urlToDataUrl(imageToInspect);
      const mimeMatch = /^data:(image\/[a-zA-Z+]+);/.exec(base64);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

      const response = await fetch('/api/inspect-meal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          mode: 'student_attendance',
          gradeGroup,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Vision verification failed.');
      }
      const res = payload.result;
      const detectedItems: string[] = Array.isArray(res.foodItems) ? res.foodItems : [];
      if (detectedItems.length > 0) {
        setMealItemsText(detectedItems.slice(0, 6).join(', '));
      }
      const filled = Number(res.platesWithFood || 0) > 0;
      setHasFilledPlate(filled);
      setVisionVerified(true);
      setVisionNote(
        String(
          res.mealSummary ||
            `Detected ${res.studentsDetected || 0} student(s) and ${res.platesWithFood || 0} filled plate(s).`
        ).slice(0, 290)
      );
      onNotify(
        filled ? 'success' : 'info',
        filled
          ? `Plate verified: ${res.platesWithFood} filled plate(s) detected.`
          : 'No filled plate clearly detected. You can adjust manually.'
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to verify plate photo.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleEditRecord = (record: StudentMealRecord) => {
    stopCamera();
    setEditingId(record.id);
    setRosterId(record.rosterId || '');
    setStudentName(record.studentName);
    setRollNumber(record.rollNumber);
    setGender(record.gender || 'Male');
    setAge(record.age ?? 9);
    setClassName(record.className);
    setSection(record.section || 'A');
    setGuardianName(record.guardianName || '');
    setMatchedConfidence(record.matchedConfidence ?? 0);
    setGradeGroup(record.gradeGroup);
    setDateKey(record.dateKey);
    setMealItemsText(record.mealItems.join(', '));
    setHasFilledPlate(record.hasFilledPlate);
    setVisionVerified(record.visionVerified);
    setVisionNote(record.visionNote);
    setNotes(record.notes);
    setPhotoPreviewUrl(record.photoThumbUrl);
    setPhotoThumbUrl(record.photoThumbUrl);
    setCameraError(null);
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    if (!studentName.trim() || !rollNumber.trim() || !className.trim()) {
      onNotify('error', 'Please enter student name, roll number, and class.');
      return;
    }
    const mealItems = mealItemsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);

    setIsSaving(true);
    try {
      const data = {
        rosterId,
        studentName: studentName.trim(),
        rollNumber: rollNumber.trim(),
        gender,
        age,
        className: className.trim(),
        section: section.trim().toUpperCase() || 'A',
        gradeGroup,
        guardianName: guardianName.trim(),
        mealItems,
        hasFilledPlate,
        visionVerified,
        matchedConfidence,
        visionNote: visionNote.trim(),
        photoThumbUrl,
        dateKey,
        notes: notes.trim(),
      };
      if (editingId) {
        await updateStudentMealRecord(editingId, data);
        onNotify('success', `Updated record for ${data.studentName} (Roll ${data.rollNumber}).`);
      } else {
        await createStudentMealRecord({ uid: userUid, school, data });
        onNotify('success', `Saved meal record for ${data.studentName} (Roll ${data.rollNumber}).`);
      }
      resetForm();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save student record.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (record: StudentMealRecord) => {
    try {
      await deleteStudentMealRecord(record.id);
      if (editingId === record.id) {
        resetForm();
      }
      onNotify('info', `Removed record for ${record.studentName}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete record.');
    }
  };

  const filtered = records.filter((r) => {
    if (gradeFilter !== 'ALL' && r.gradeGroup !== gradeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.rollNumber.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q) ||
        r.mealItems.some((m) => m.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Capture & Details Form */}
      <section
        ref={formTopRef}
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Update Student Meal Record' : 'Capture Student Taking Meal'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Photograph the student holding their filled plate, verify the meal, and record who is taking it.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-5">
          {/* Left: Photo Capture Box */}
          <div className="lg:col-span-5 space-y-3">
            <div className="relative bg-slate-900 rounded-md overflow-hidden aspect-[4/3] flex items-center justify-center border border-slate-200">
              {cameraActive ? (
                <>
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={handleCaptureSnapshot}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 shadow cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Take Photo
                  </button>
                </>
              ) : photoPreviewUrl ? (
                <>
                  <img
                    src={photoPreviewUrl}
                    alt={studentName ? `${studentName} with meal plate` : 'Student holding meal plate'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoPreviewUrl('');
                      setPhotoThumbUrl('');
                      setVisionVerified(false);
                      setVisionNote('');
                    }}
                    aria-label="Remove photo"
                    className="absolute top-2 right-2 p-1.5 bg-slate-900/75 text-white rounded hover:bg-slate-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <div className="text-center text-slate-300 px-6">
                  <Camera className="w-8 h-8 mx-auto mb-2 text-slate-500" />
                  <p className="text-xs font-medium">No student photo captured yet</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Use the camera, upload a photo, or try the sample plate line image.
                  </p>
                </div>
              )}
            </div>

            {cameraError && (
              <p className="text-[11px] text-red-700 leading-snug">{cameraError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Close Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                  Use Camera
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileUpload}
                className="hidden"
              />

              <button
                type="button"
                onClick={handleUseSample}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                Use Sample
              </button>

              {(photoPreviewUrl || photoThumbUrl) && (
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={handleVerifyWithVision}
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-300 rounded-md hover:bg-teal-100 disabled:opacity-60 cursor-pointer"
                >
                  {isVerifying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ScanSearch className="w-3.5 h-3.5" />
                  )}
                  Verify Plate
                </button>
              )}
            </div>

            {visionNote && (
              <p className="text-[11px] text-teal-900 bg-teal-50 border border-teal-200 rounded-md px-3 py-2 leading-relaxed">
                {visionNote}
              </p>
            )}
          </div>

          {/* Right: Student Identity & Meal Details */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Student Full Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="e.g. Aarav Kumar"
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Roll Number <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  placeholder="e.g. 14"
                  className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Class <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="e.g. Class 4"
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Section</label>
                <input
                  type="text"
                  maxLength={16}
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  placeholder="e.g. A"
                  className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as StudentGender)}
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Age</label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Parent / Guardian (optional)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  placeholder="e.g. Rajesh Kumar"
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Grade Group</label>
                <select
                  value={gradeGroup}
                  onChange={(e) => setGradeGroup(e.target.value as GradeGroup)}
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white"
                >
                  <option value="PRIMARY">Primary (Classes 1–5)</option>
                  <option value="UPPER_PRIMARY">Upper Primary (Classes 6–8)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Meal Date</label>
                <input
                  type="date"
                  value={dateKey}
                  onChange={(e) => setDateKey(e.target.value)}
                  className="w-full text-sm font-mono border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Meal Items on Plate (comma-separated)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={mealItemsText}
                  onChange={(e) => setMealItemsText(e.target.value)}
                  placeholder="e.g. Steamed Rice, Yellow Dal, Carrot-Pea Sabzi"
                  className="w-full text-sm border border-slate-300 rounded-md px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasFilledPlate}
                    onChange={(e) => setHasFilledPlate(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  Plate contains cooked meal
                </label>
                {visionVerified && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Verified by computer vision
                  </span>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Remarks (optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Extra serving requested, washed hands before queue"
                  className="w-full text-xs border border-slate-300 rounded-md px-3 py-2"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                {userUid
                  ? photoThumbUrl
                    ? 'Compact photo thumbnail ready to save.'
                    : 'Optional: add a student photo before saving.'
                  : 'Sign in with Google to save and edit student records.'}
              </span>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {editingId ? 'Update Record' : 'Save Student Record'}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md self-start">
          {(
            [
              { id: 'ALL', label: `All (${records.length})` },
              { id: 'PRIMARY', label: 'Primary' },
              { id: 'UPPER_PRIMARY', label: 'Upper Primary' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setGradeFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                gradeFilter === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, roll no., class, or meal..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
          />
        </div>
      </div>

      {/* Saved Student Meal Records */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Saved Student Meal Records</h2>
          <span className="text-xs text-slate-500 tabular-nums">{filtered.length} shown</span>
        </div>

        {!userUid ? (
          <div className="p-10 text-center space-y-3">
            <UserRound className="w-7 h-7 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">
              Sign in to save and update student plate records
            </h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Each student&apos;s photo, meal items, and identity details are stored securely so you can review or edit them anytime.
            </p>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <UserRound className="w-7 h-7 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">No student meal records yet</h3>
            <p className="text-xs text-slate-500">
              Capture a photo above, enter the student&apos;s name and roll number, and click Save Student Record.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filtered.map((rec) => (
              <article
                key={rec.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-slate-50/70 transition-colors"
              >
                {/* Thumbnail */}
                <div className="w-24 h-20 rounded-md overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                  {rec.photoThumbUrl ? (
                    <img
                      src={rec.photoThumbUrl}
                      alt={`${rec.studentName} meal plate`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserRound className="w-6 h-6 text-slate-400" />
                  )}
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">{rec.studentName}</h3>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-xs font-mono text-slate-700">Roll {rec.rollNumber}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-600">
                      {rec.gender || 'Male'} · {rec.className}
                      {rec.section ? `-${rec.section}` : ''}
                      {rec.age ? ` · Age ${rec.age}` : ''}
                    </span>
                    {rec.matchedConfidence > 0 && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-xs font-mono text-blue-700">
                          {rec.matchedConfidence}% face match
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-xs text-slate-700">
                    Meal: {rec.mealItems.length > 0 ? rec.mealItems.join(', ') : 'Not specified'}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                    <span
                      className={`font-medium ${
                        rec.hasFilledPlate ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {rec.hasFilledPlate ? 'Filled plate' : 'Empty / partial plate'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{rec.visionVerified ? 'Vision verified' : 'Manual entry'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{rec.dateKey}</span>
                    <span aria-hidden="true">·</span>
                    <span>Updated {formatTimestamp(rec.updatedAt || rec.createdAt)}</span>
                  </div>

                  {rec.notes && (
                    <p className="text-[11px] text-slate-600 truncate">{rec.notes}</p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditRecord(rec)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${rec.studentName}`}
                    onClick={() => handleDelete(rec)}
                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
