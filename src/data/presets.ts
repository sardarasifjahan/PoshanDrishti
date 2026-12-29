import type { GradeGroup, ScenePreset, SensorReadings } from '../types/poshan';

export const HARDWARE_IMAGE_URL = '/src/assets/images/iot_edge_device_1798562889538.jpg';

export const SCENE_PRESETS: ScenePreset[] = [
  {
    id: 'compliant_thali',
    label: 'Compliant School Thali',
    shortDesc: 'Hot rice, thick dal, vegetable sabzi, curd, and banana',
    imageUrl: '/src/assets/images/meal_compliant_thali_1798562888258.jpg',
    mode: 'meal_quality',
    gradeGroup: 'PRIMARY',
    sensors: {
      temperatureC: 68,
      humidityPct: 54,
      gasVocPpm: 42,
      waterTdsPpm: 168,
      plateWeightG: 365,
      handwashCount: 148,
    },
  },
  {
    id: 'flagged_quality',
    label: 'Flagged Sub-Standard Meal',
    shortDesc: 'Diluted watery dal, missing vegetables, stained counter',
    imageUrl: '/src/assets/images/meal_flagged_quality_1798562889155.jpg',
    mode: 'meal_quality',
    gradeGroup: 'PRIMARY',
    sensors: {
      temperatureC: 48,
      humidityPct: 81,
      gasVocPpm: 164,
      waterTdsPpm: 548,
      plateWeightG: 205,
      handwashCount: 34,
    },
  },
  {
    id: 'student_plate_line',
    label: 'Student Plate Attendance Line',
    shortDesc: 'Serving corridor camera with students holding filled plates',
    imageUrl: '/src/assets/images/students_plate_line_1798562889682.jpg',
    mode: 'student_attendance',
    gradeGroup: 'PRIMARY',
    sensors: {
      temperatureC: 66,
      humidityPct: 58,
      gasVocPpm: 48,
      waterTdsPpm: 192,
      plateWeightG: 348,
      handwashCount: 176,
    },
  },
];

export const DEFAULT_SENSORS: SensorReadings = { ...SCENE_PRESETS[0].sensors };

export const SENSOR_NORMS = {
  temperatureC: { minSafe: 60, unit: '°C', label: 'Serving Temp', rule: '>= 60°C hot-hold' },
  humidityPct: { maxSafe: 78, unit: '%', label: 'Kitchen Humidity', rule: '<= 78% RH' },
  gasVocPpm: { maxSafe: 120, unit: 'ppm', label: 'Spoilage VOC (MQ-135)', rule: '<= 120 ppm' },
  waterTdsPpm: { maxSafe: 500, unit: 'ppm', label: 'Water TDS', rule: '<= 500 ppm BIS' },
  handwashCount: { unit: 'cycles', label: 'Handwash Triggers', rule: 'Ultrasonic counter' },
};

export function getMinWeightForGrade(gradeGroup: GradeGroup): number {
  return gradeGroup === 'PRIMARY' ? 250 : 380;
}

export function getNutritionNorm(gradeGroup: GradeGroup) {
  return gradeGroup === 'PRIMARY'
    ? { calories: 450, proteinG: 12, label: 'Primary (Classes 1–5)' }
    : { calories: 700, proteinG: 20, label: 'Upper Primary (Classes 6–8)' };
}

export function evaluateSensorBreaches(sensors: SensorReadings, gradeGroup: GradeGroup): string[] {
  const breaches: string[] = [];
  if (sensors.temperatureC < 60) breaches.push(`Serving temperature low (${sensors.temperatureC}°C < 60°C)`);
  if (sensors.humidityPct > 78) breaches.push(`Kitchen humidity high (${sensors.humidityPct}% > 78%)`);
  if (sensors.gasVocPpm > 120) breaches.push(`Spoilage gas VOC elevated (${sensors.gasVocPpm} ppm > 120 ppm)`);
  if (sensors.waterTdsPpm > 500) breaches.push(`Drinking water TDS unsafe (${sensors.waterTdsPpm} ppm > 500 ppm)`);
  const minW = getMinWeightForGrade(gradeGroup);
  if (sensors.plateWeightG < minW) breaches.push(`Plate weight below norm (${sensors.plateWeightG} g < ${minW} g)`);
  return breaches;
}

export const DEFAULT_SCHOOL_DRAFT = {
  id: 'gps-rampur-01',
  schoolCode: 'UDISE-09120401102',
  name: 'Govt. Primary School Rampur',
  district: 'Varanasi',
  block: 'Kashi Vidyapeeth',
  enrolledPrimary: 184,
  enrolledUpperPrimary: 126,
  deviceId: 'PD-NODE-VNS-014',
};

export interface BomItem {
  component: string;
  spec: string;
  purpose: string;
  estInr: number;
}

export const HARDWARE_BOM: BomItem[] = [
  {
    component: 'Compute Unit',
    spec: 'Raspberry Pi 5 (4GB) + MicroSD 64GB',
    purpose: 'Edge frame capture, sensor fusion, offline queue',
    estInr: 6200,
  },
  {
    component: 'Optical Camera',
    spec: '8MP Wide-Angle CSI Camera (IR-Cut)',
    purpose: 'Plate quality, food item, and student-with-plate detection',
    estInr: 1350,
  },
  {
    component: 'Thermal Sensor',
    spec: 'MLX90640 / MLX90614 IR Array',
    purpose: 'Non-contact hot-hold temperature verification (>= 60°C)',
    estInr: 950,
  },
  {
    component: 'Spoilage Gas & Air',
    spec: 'MQ-135 + BME280 / DHT22',
    purpose: 'VOC/ammonia spoilage indicators and kitchen humidity',
    estInr: 520,
  },
  {
    component: 'Water Quality Probe',
    spec: 'Analog TDS Meter V1.0 + ADC (ADS1115)',
    purpose: 'Drinking and cooking water dissolved solids check',
    estInr: 680,
  },
  {
    component: 'Load Cell Scale',
    spec: '5kg Load Cell + HX711 + SS Tray Pad',
    purpose: 'Automatic portion weight validation against PM POSHAN norms',
    estInr: 590,
  },
  {
    component: 'Handwash Sensor',
    spec: 'HC-SR04 Ultrasonic Module',
    purpose: 'Counts student handwash cycles before meal queue',
    estInr: 180,
  },
  {
    component: 'Connectivity & Power',
    spec: 'SIM7600 4G LTE + UPS Battery Hat (18650)',
    purpose: 'Real-time SMS/data alerts to DEO/BEO during power cuts',
    estInr: 2450,
  },
  {
    component: 'Enclosure & OLED',
    spec: 'IP54 Aluminum Case + 0.96" SSD1306 OLED',
    purpose: 'Heat/steam protection and instant kitchen readout',
    estInr: 1180,
  },
];

export const DISTRICT_ALERT_RECIPIENTS = [
  'District Education Officer (DEO)',
  'Block Education Officer (BEO)',
  'District Nodal Officer — PM POSHAN',
  'School Headmaster & SMC Chair',
];

export const ADMIN_EMAIL = 'sardarasifjahan786@gmail.com';
