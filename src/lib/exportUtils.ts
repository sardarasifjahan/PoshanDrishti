import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  AlertRecord,
  AttendanceLogRecord,
  ExportPeriod,
  InspectionRecord,
  RationStockItem,
  SchoolRecord,
  StudentMealRecord,
} from '../types/poshan';
import { getMillis, getTodayDateKey } from './firestoreService';
import type { LocalHygieneEntry } from './menuVerification';

export interface ComplianceExportInput {
  period: ExportPeriod;
  school: SchoolRecord | null;
  schools: SchoolRecord[];
  inspections: InspectionRecord[];
  attendanceLogs: AttendanceLogRecord[];
  studentMeals: StudentMealRecord[];
  alerts: AlertRecord[];
  rationStock: RationStockItem[];
  hygieneLogs: LocalHygieneEntry[];
}

function getPeriodCutoffMs(period: ExportPeriod): number {
  const now = new Date();
  if (period === 'daily') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return start;
  }
  if (period === 'weekly') {
    return Date.now() - 7 * 24 * 60 * 60 * 1000;
  }
  return Date.now() - 30 * 24 * 60 * 60 * 1000;
}

function periodLabel(period: ExportPeriod): string {
  if (period === 'daily') return 'Daily Register';
  if (period === 'weekly') return 'Weekly Report (7 Days)';
  return 'Monthly Compliance Register (30 Days)';
}

function filterByPeriod<T extends { createdAt?: unknown; dateKey?: string }>(
  items: T[],
  period: ExportPeriod
): T[] {
  const cutoff = getPeriodCutoffMs(period);
  const today = getTodayDateKey();
  return items.filter((item) => {
    if (period === 'daily' && item.dateKey) return item.dateKey === today;
    const ms = getMillis(item.createdAt);
    if (ms > 0) return ms >= cutoff;
    if (item.dateKey) {
      const parsed = Date.parse(item.dateKey);
      if (Number.isFinite(parsed)) return parsed >= cutoff;
    }
    return true;
  });
}

function safeDateStr(val: unknown, fallback = ''): string {
  const ms = getMillis(val);
  if (!ms) return fallback || '—';
  return new Date(ms).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function exportComplianceExcel(input: ComplianceExportInput): string {
  const { period, school } = input;
  const schoolName = school?.name || 'PoshanDrishti School';
  const today = getTodayDateKey();
  const insp = filterByPeriod(input.inspections, period);
  const att = filterByPeriod(input.attendanceLogs, period);
  const meals = filterByPeriod(input.studentMeals, period);
  const alts = filterByPeriod(input.alerts, period);
  const hyg = filterByPeriod(input.hygieneLogs, period);

  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive Summary
  const avgQuality =
    insp.length > 0 ? Math.round(insp.reduce((s, r) => s + r.overallScore, 0) / insp.length) : 0;
  const avgHygiene =
    insp.length > 0 ? Math.round(insp.reduce((s, r) => s + r.hygieneScore, 0) / insp.length) : 0;
  const totalPlates = att.reduce((s, r) => s + r.platesWithFood, 0);
  const avgCal =
    insp.length > 0 ? Math.round(insp.reduce((s, r) => s + r.caloriesEstimate, 0) / insp.length) : 0;
  const avgPro =
    insp.length > 0
      ? Number((insp.reduce((s, r) => s + r.proteinEstimateG, 0) / insp.length).toFixed(1))
      : 0;

  const summaryRows = [
    ['Field', 'Value'],
    ['Report Type', `PM POSHAN ${periodLabel(period)}`],
    ['Generated Date', today],
    ['School Name', schoolName],
    ['UDISE Code', school?.schoolCode || '—'],
    ['District / Block', `${school?.district || '—'} / ${school?.block || '—'}`],
    ['Schools Covered', input.schools.length || 1],
    ['Total Inspections', insp.length],
    ['Avg Meal Quality Score', `${avgQuality}/100`],
    ['Avg Hygiene Score', `${avgHygiene}/100`],
    ['Avg Calories / Meal', `${avgCal} kcal`],
    ['Avg Protein / Meal', `${avgPro} g`],
    ['Total Filled Plates Logged', totalPlates],
    ['Individual Student Records', meals.length],
    ['Open Alerts in Period', alts.filter((a) => a.status === 'OPEN').length],
    ['Hygiene Checklists Completed', hyg.length],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Summary');

  // Sheet 2: Attendance Register
  const attSheet = att.map((r) => ({
    Date: r.dateKey,
    School: r.schoolName,
    GradeGroup: r.gradeGroup,
    StudentsDetected: r.studentsDetected,
    FilledPlates: r.platesWithFood,
    EmptyPlates: r.emptyPlates,
    AvgPlateWeightG: r.avgPlateWeightG,
    MealType: r.mealType,
    VisionVerified: r.verifiedByVision ? 'Yes' : 'No',
    Notes: r.notes,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(attSheet), 'Attendance');

  // Sheet 3: Student Plate Records
  const stuSheet = meals.map((r) => ({
    Date: r.dateKey,
    RollNumber: r.rollNumber,
    StudentName: r.studentName,
    Gender: r.gender,
    Class: `${r.className}-${r.section}`,
    GradeGroup: r.gradeGroup,
    FilledPlate: r.hasFilledPlate ? 'Yes' : 'No',
    MealItems: r.mealItems.join(', '),
    MatchConfidencePct: r.matchedConfidence,
    VisionVerified: r.visionVerified ? 'Yes' : 'No',
    Notes: r.notes,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stuSheet), 'Student_Meals');

  // Sheet 4: Meal Quality Audits
  const inspSheet = insp.map((r) => ({
    Date: safeDateStr(r.createdAt),
    School: r.schoolName,
    Source: r.sourceLabel,
    GradeGroup: r.gradeGroup,
    Status: r.status,
    QualityScore: r.overallScore,
    HygieneScore: r.hygieneScore,
    CaloriesKcal: r.caloriesEstimate,
    ProteinG: r.proteinEstimateG,
    TempC: r.temperatureC,
    WaterTdsPpm: r.waterTdsPpm,
    VocPpm: r.gasVocPpm,
    PlateWeightG: r.plateWeightG,
    Items: r.foodItems.join(', '),
    Summary: r.summary,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(inspSheet), 'Meal_Audits');

  // Sheet 5: Ration Stock
  const rationSheet = input.rationStock.map((r) => ({
    Item: r.name,
    Unit: r.unit,
    OpeningQty: r.openingQty,
    CurrentQty: r.currentQty,
    MinThreshold: r.minThreshold,
    Status: r.currentQty <= r.minThreshold ? 'LOW STOCK' : 'ADEQUATE',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rationSheet), 'Ration_Stock');

  // Sheet 6: Kitchen Hygiene
  const hygSheet = hyg.map((h) => ({
    Date: h.dateKey,
    Inspector: h.inspectorName,
    ScorePct: h.scorePct,
    PassedChecks: h.items.filter((i) => i.checked).length,
    TotalChecks: h.items.length,
    Notes: h.notes,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hygSheet), 'Kitchen_Hygiene');

  // Sheet 7: Alerts
  const altSheet = alts.map((a) => ({
    Date: safeDateStr(a.createdAt),
    School: a.schoolName,
    Severity: a.severity,
    Category: a.category,
    Status: a.status,
    Recipient: a.recipientRole,
    Title: a.title,
    ResolutionNote: a.resolutionNote,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(altSheet), 'Alerts');

  const filename = `PM-POSHAN-${period}-${today}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function exportCompliancePdf(input: ComplianceExportInput): string {
  const { period, school } = input;
  const schoolName = school?.name || 'Govt. Primary School Rampur';
  const today = getTodayDateKey();
  const insp = filterByPeriod(input.inspections, period);
  const att = filterByPeriod(input.attendanceLogs, period);
  const meals = filterByPeriod(input.studentMeals, period);
  const alts = filterByPeriod(input.alerts, period);
  const hyg = filterByPeriod(input.hygieneLogs, period);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Clean government register header
  doc.setFillColor(15, 118, 110); // teal-700
  doc.rect(0, 0, pageW, 68, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('PoshanDrishti — PM POSHAN Compliance Register', 36, 30);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`${periodLabel(period)}  |  Generated: ${today}`, 36, 48);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`School: ${schoolName}`, 36, 92);
  doc.text(`UDISE: ${school?.schoolCode || '—'}  |  District: ${school?.district || '—'}  |  Block: ${school?.block || '—'}`, 36, 108);

  const avgQuality =
    insp.length > 0 ? Math.round(insp.reduce((s, r) => s + r.overallScore, 0) / insp.length) : 0;
  const avgHygiene =
    insp.length > 0 ? Math.round(insp.reduce((s, r) => s + r.hygieneScore, 0) / insp.length) : 0;
  const totalPlates = att.reduce((s, r) => s + r.platesWithFood, 0);
  const openAlerts = alts.filter((a) => a.status === 'OPEN').length;

  autoTable(doc, {
    startY: 124,
    head: [['Key Metric', 'Value', 'Key Metric', 'Value']],
    body: [
      ['Total Filled Plates', String(totalPlates), 'Meal Audits', String(insp.length)],
      ['Avg Quality Score', `${avgQuality}/100`, 'Avg Hygiene Score', `${avgHygiene}/100`],
      ['Student Records', String(meals.length), 'Open Alerts', String(openAlerts)],
      ['Hygiene Checklists', String(hyg.length), 'Low Stock Items', String(input.rationStock.filter((i) => i.currentQty <= i.minThreshold).length)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 5 },
    margin: { left: 36, right: 36 },
  });

  let y = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 220;
  y += 20;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Attendance Batch Register', 36, y);
  autoTable(doc, {
    startY: y + 6,
    head: [['Date', 'Grade', 'Students', 'Filled', 'Empty', 'Weight (g)', 'Meal Served']],
    body:
      att.length > 0
        ? att.slice(0, 25).map((r) => [
            r.dateKey,
            r.gradeGroup === 'PRIMARY' ? 'Primary' : 'Upper',
            String(r.studentsDetected),
            String(r.platesWithFood),
            String(r.emptyPlates),
            String(r.avgPlateWeightG),
            r.mealType.slice(0, 32),
          ])
        : [['—', 'No attendance batches recorded in selected period', '', '', '', '', '']],
    headStyles: { fillColor: [15, 118, 110], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 4 },
    margin: { left: 36, right: 36 },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 60) + 18;
  if (y > 680) {
    doc.addPage();
    y = 44;
  }

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Meal Quality & Nutrition Audit', 36, y);
  autoTable(doc, {
    startY: y + 6,
    head: [['Date', 'Source', 'Status', 'Score', 'kcal', 'Protein', 'Temp', 'TDS']],
    body:
      insp.length > 0
        ? insp.slice(0, 20).map((r) => [
            safeDateStr(r.createdAt),
            r.sourceLabel.slice(0, 22),
            r.status,
            `${r.overallScore}/100`,
            String(r.caloriesEstimate),
            `${r.proteinEstimateG}g`,
            `${r.temperatureC}C`,
            `${r.waterTdsPpm}`,
          ])
        : [['—', 'No meal audits recorded in selected period', '', '', '', '', '', '']],
    headStyles: { fillColor: [51, 65, 85], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 4 },
    margin: { left: 36, right: 36 },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 60) + 18;
  if (y > 680) {
    doc.addPage();
    y = 44;
  }

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('3. Ration Stock & Kitchen Hygiene Snapshot', 36, y);
  autoTable(doc, {
    startY: y + 6,
    head: [['Item', 'Opening', 'Current', 'Min Threshold', 'Status']],
    body: input.rationStock.map((i) => [
      i.name,
      `${i.openingQty} ${i.unit}`,
      `${i.currentQty} ${i.unit}`,
      `${i.minThreshold} ${i.unit}`,
      i.currentQty <= i.minThreshold ? 'LOW STOCK' : 'OK',
    ]),
    headStyles: { fillColor: [180, 83, 9], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 4 },
    margin: { left: 36, right: 36 },
  });

  // Signature block for official submission
  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 60) + 34;
  if (y > 760) {
    doc.addPage();
    y = 60;
  }
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text('___________________________', 36, y);
  doc.text('___________________________', pageW - 210, y);
  doc.text('Headmaster Signature & Seal', 36, y + 14);
  doc.text('Block / District Officer', pageW - 210, y + 14);

  const filename = `PM-POSHAN-${period}-${today}.pdf`;
  doc.save(filename);
  return filename;
}
