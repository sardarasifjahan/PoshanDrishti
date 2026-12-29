import { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Database, Loader2, Radio, Save, ShieldCheck } from 'lucide-react';
import { DEFAULT_SCHOOL_DRAFT, HARDWARE_BOM, HARDWARE_IMAGE_URL } from '../data/presets';
import { seedSampleSchoolData, upsertSchoolProfile } from '../lib/firestoreService';
import type { SchoolRecord } from '../types/poshan';

interface HardwareBlueprintProps {
  userUid: string | null;
  school: SchoolRecord | null;
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function HardwareBlueprint({
  userUid,
  school,
  onRequireSignIn,
  onNotify,
}: HardwareBlueprintProps) {
  const [name, setName] = useState(school?.name || DEFAULT_SCHOOL_DRAFT.name);
  const [schoolCode, setSchoolCode] = useState(school?.schoolCode || DEFAULT_SCHOOL_DRAFT.schoolCode);
  const [district, setDistrict] = useState(school?.district || DEFAULT_SCHOOL_DRAFT.district);
  const [block, setBlock] = useState(school?.block || DEFAULT_SCHOOL_DRAFT.block);
  const [enrolledPrimary, setEnrolledPrimary] = useState(school?.enrolledPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledPrimary);
  const [enrolledUpperPrimary, setEnrolledUpperPrimary] = useState(school?.enrolledUpperPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary);
  const [deviceId, setDeviceId] = useState(school?.deviceId || DEFAULT_SCHOOL_DRAFT.deviceId);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (school) {
      setName(school.name);
      setSchoolCode(school.schoolCode);
      setDistrict(school.district);
      setBlock(school.block);
      setEnrolledPrimary(school.enrolledPrimary);
      setEnrolledUpperPrimary(school.enrolledUpperPrimary);
      setDeviceId(school.deviceId);
    }
  }, [school]);

  const totalBomInr = HARDWARE_BOM.reduce((sum, item) => sum + item.estInr, 0);

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setSaving(true);
    try {
      await upsertSchoolProfile(userUid, school, {
        name: name.trim(),
        schoolCode: schoolCode.trim(),
        district: district.trim(),
        block: block.trim(),
        enrolledPrimary,
        enrolledUpperPrimary,
        deviceId: deviceId.trim(),
      });
      onNotify('success', 'School profile and edge device configuration saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save school profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedSamples = async () => {
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setSeeding(true);
    try {
      await seedSampleSchoolData(userUid);
      onNotify('success', 'Loaded sample school inspections, alerts, and attendance records.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not load sample data.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Edge Hardware Architecture &amp; School Configuration
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
          Device Blueprint &amp; School Setup
        </h1>
      </div>

      {/* Hardware Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden items-stretch">
        <div className="lg:col-span-7 bg-slate-900 min-h-[260px] flex items-center justify-center">
          {imgFailed ? (
            <div className="p-8 text-center text-slate-300">
              <Cpu className="w-10 h-10 mx-auto mb-2 text-slate-500" />
              <p className="text-sm font-medium">PoshanDrishti Wall-Mounted Edge Unit</p>
            </div>
          ) : (
            <img
              src={HARDWARE_IMAGE_URL}
              alt="PoshanDrishti rugged wall-mounted school kitchen monitoring unit"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">
              Compact Field Unit for Govt. School Kitchens
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Designed to mount above the serving window with minimal wiring. Combines wide-angle optical vision, non-contact thermal reading, MQ-135 spoilage gas detection, drinking water TDS probing, load-cell weight validation, and ultrasonic handwash counting.
            </p>
            <div className="space-y-2.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-start gap-2.5">
                <Cpu className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">Edge Capture &amp; Offline Queue:</span>{' '}
                  <span className="text-slate-600">Stores snapshots and readings locally if rural power or connectivity drops.</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Radio className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">4G GSM Alerting:</span>{' '}
                  <span className="text-slate-600">Transmits critical quality or spoilage alerts directly to DEO/BEO officers.</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">IP54 Steam-Resistant Enclosure:</span>{' '}
                  <span className="text-slate-600">Powder-coated aluminum shell protects electronics against kitchen heat and humidity.</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-end justify-between">
            <div>
              <div className="text-[11px] text-slate-500">Estimated Unit BOM Cost</div>
              <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                ₹{totalBomInr.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="text-[11px] text-slate-500 text-right">
              Prototype single-unit estimate<br />Lower at district batch scale
            </div>
          </div>
        </div>
      </section>

      {/* Bill of Materials */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Hardware Bill of Materials</h2>
          <span className="text-xs font-mono text-slate-500">{HARDWARE_BOM.length} modules</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-5 font-medium">Module</th>
                <th className="py-2.5 px-4 font-medium">Recommended Hardware</th>
                <th className="py-2.5 px-4 font-medium">Role in PM POSHAN Device</th>
                <th className="py-2.5 px-5 font-medium text-right">Est. Cost (INR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {HARDWARE_BOM.map((item) => (
                <tr key={item.component} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-5 font-semibold text-slate-900 whitespace-nowrap">
                    {item.component}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {item.spec}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{item.purpose}</td>
                  <td className="py-2.5 px-5 text-right font-mono tabular-nums text-slate-900">
                    ₹{item.estInr.toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* School Registration Form */}
      <form
        onSubmit={handleSaveSchool}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Registered School &amp; Node Mapping</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Used for alert routing, PM POSHAN attendance denominators, and inspection logs.
            </p>
          </div>
          {userUid && !school && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedSamples}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-300 rounded-md hover:bg-teal-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
              Load Sample School Records
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">School Name</label>
            <input
              type="text"
              required
              maxLength={140}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">UDISE School Code</label>
            <input
              type="text"
              required
              maxLength={40}
              value={schoolCode}
              onChange={(e) => setSchoolCode(e.target.value)}
              className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
            <input
              type="text"
              required
              maxLength={80}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Block</label>
            <input
              type="text"
              required
              maxLength={80}
              value={block}
              onChange={(e) => setBlock(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Device Node ID</label>
            <input
              type="text"
              required
              maxLength={48}
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Enrolled Primary (1–5)</label>
            <input
              type="number"
              min={0}
              max={5000}
              value={enrolledPrimary}
              onChange={(e) => setEnrolledPrimary(Number(e.target.value))}
              className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Enrolled Upper Primary (6–8)</label>
            <input
              type="number"
              min={0}
              max={5000}
              value={enrolledUpperPrimary}
              onChange={(e) => setEnrolledUpperPrimary(Number(e.target.value))}
              className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <div className="text-xs text-slate-500">
            {school ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Synced with Firestore
              </span>
            ) : (
              'Sign in to save your school configuration to Firestore.'
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save School Profile
          </button>
        </div>
      </form>
    </div>
  );
}
