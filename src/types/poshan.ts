export type InspectionMode = 'meal_quality' | 'student_attendance' | 'kitchen_hygiene';
export type GradeGroup = 'PRIMARY' | 'UPPER_PRIMARY';
export type InspectionStatus = 'PASS' | 'WARNING' | 'CRITICAL';
export type AlertSeverity = 'WARNING' | 'CRITICAL';
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
export type AlertCategory =
  | 'NONE'
  | 'FOOD_QUALITY'
  | 'HYGIENE'
  | 'TEMPERATURE'
  | 'SPOILAGE_GAS'
  | 'WATER_TDS'
  | 'PORTION_WEIGHT';

export interface SensorReadings {
  temperatureC: number;
  humidityPct: number;
  gasVocPpm: number;
  waterTdsPpm: number;
  plateWeightG: number;
  handwashCount: number;
}

export interface VisionDetection {
  label: string;
  category: 'FOOD' | 'STUDENT' | 'FILLED_PLATE' | 'EMPTY_PLATE' | 'HYGIENE_RISK' | 'HYGIENE_OK';
  box_2d: [number, number, number, number];
}

export interface VisionInspectionResult {
  overallScore: number;
  status: InspectionStatus;
  mealSummary: string;
  foodItems: string[];
  portionCompliance: 'ADEQUATE' | 'UNDER_PORTIONED' | 'EXCESS' | 'NOT_VISIBLE';
  caloriesEstimate: number;
  proteinEstimateG: number;
  hygieneScore: number;
  hygieneIssues: string[];
  hygienePositives: string[];
  studentsDetected: number;
  platesWithFood: number;
  emptyPlates: number;
  detections: VisionDetection[];
  alertCategory: AlertCategory;
  alertTitle: string;
  alertMessage: string;
  recommendedAction: string;
}

export interface SchoolRecord {
  id: string;
  schoolCode: string;
  name: string;
  district: string;
  block: string;
  enrolledPrimary: number;
  enrolledUpperPrimary: number;
  deviceId: string;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InspectionRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  ownerId: string;
  sourceLabel: string;
  mode: InspectionMode;
  gradeGroup: GradeGroup;
  overallScore: number;
  status: InspectionStatus;
  foodItems: string[];
  caloriesEstimate: number;
  proteinEstimateG: number;
  hygieneScore: number;
  hygieneIssues: string[];
  studentsDetected: number;
  platesWithFood: number;
  emptyPlates: number;
  temperatureC: number;
  humidityPct: number;
  gasVocPpm: number;
  waterTdsPpm: number;
  plateWeightG: number;
  handwashCount: number;
  summary: string;
  recommendedAction: string;
  createdAt?: unknown;
}

export interface AlertRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  district: string;
  inspectionId: string;
  ownerId: string;
  severity: AlertSeverity;
  category: Exclude<AlertCategory, 'NONE'>;
  title: string;
  message: string;
  recipientRole: string;
  status: AlertStatus;
  resolutionNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceLogRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  ownerId: string;
  dateKey: string;
  gradeGroup: GradeGroup;
  studentsDetected: number;
  platesWithFood: number;
  emptyPlates: number;
  mealType: string;
  avgPlateWeightG: number;
  verifiedByVision: boolean;
  notes: string;
  createdAt?: unknown;
}

export type StudentGender = 'Male' | 'Female' | 'Other';

export interface StudentRosterRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  ownerId: string;
  studentName: string;
  rollNumber: string;
  gender: StudentGender;
  age: number;
  className: string;
  section: string;
  gradeGroup: GradeGroup;
  guardianName: string;
  photoThumbUrl: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentMealRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  ownerId: string;
  rosterId: string;
  studentName: string;
  rollNumber: string;
  gender: StudentGender;
  age: number;
  className: string;
  section: string;
  gradeGroup: GradeGroup;
  guardianName: string;
  mealItems: string[];
  hasFilledPlate: boolean;
  visionVerified: boolean;
  matchedConfidence: number;
  visionNote: string;
  photoThumbUrl: string;
  dateKey: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveIdentifyResult {
  matchedStudentId: string;
  matchConfidence: number;
  matchReason: string;
  studentsDetected: number;
  platesWithFood: number;
  emptyPlates: number;
  mealItems: string[];
  mealQualityScore: number;
  mealStatus: InspectionStatus;
  summary: string;
  studentBox?: [number, number, number, number];
  plateBox?: [number, number, number, number];
}

export interface ScenePreset {
  id: string;
  label: string;
  shortDesc: string;
  imageUrl: string;
  mode: InspectionMode;
  gradeGroup: GradeGroup;
  sensors: SensorReadings;
}

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  role: 'school_operator' | 'district_officer';
  schoolCode: string;
  district: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
